package com.ankistreak.blood;

import android.content.Context;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/** Agent commands are validated and serialized by Blood. The platform binds
 * each operation to the lifetime of the authenticated poll and its deadline.
 * Uncommitted images stay in memory, never in the app's public storage. */
final class Media {
    private static final int MAX_BYTES = 2 * 1024 * 1024;
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private final Context app;
    private final Map<String, Portraits.Image> staged = new HashMap<>();
    private boolean foreground = true;
    private String session;
    private long epoch;
    private HttpURLConnection transfer;

    Media(Context app) { this.app = app; }

    synchronized void foreground(boolean visible) {
        foreground = visible;
        if (!visible) drop();
    }

    synchronized void bind(String id) {
        if (!foreground || id.equals(session)) return;
        drop();
        if (id.matches("[A-Za-z0-9_-]{1,128}")) session = id;
    }

    synchronized void drop() {
        epoch++;
        session = null;
        staged.clear();
        HttpURLConnection previous = transfer;
        transfer = null;
        if (previous != null) timer.execute(previous::disconnect);
    }

    private record Ticket(long epoch, long deadline) {}

    private synchronized boolean expired(Ticket ticket) {
        return !foreground || session == null || epoch != ticket.epoch ||
            System.currentTimeMillis() >= ticket.deadline;
    }

    private synchronized void check(Ticket ticket) throws IOException {
        if (expired(ticket)) throw new IOException();
    }

    void request(String body, Account.Reply reply) {
        final JSONObject request;
        final Ticket ticket;
        try {
            request = new JSONObject(body);
            synchronized (this) {
                if (!request.getString("sessionId").equals(session)) {
                    reply.send(0, "", "expired");
                    return;
                }
                ticket = new Ticket(epoch, request.getLong("deadline"));
            }
        } catch (Exception invalid) {
            reply.send(0, "", "unavailable");
            return;
        }
        worker.execute(() -> {
            try {
                check(ticket);
                String result = switch (request.getString("kind")) {
                    case "stage" -> stage(ticket, request);
                    case "create" -> create(ticket, request);
                    case "preview" -> {
                        byte[] png = Snapshot.preview(app, body, request.getInt("width"), request.getInt("height"));
                        exchange(ticket, request.getString("uploadToken"), png);
                        yield "";
                    }
                    default -> throw new IOException();
                };
                reply.send(200, result, "");
            } catch (Exception failure) {
                reply.send(0, "", expired(ticket) ? "expired" : "unavailable");
            }
        });
    }

    private String stage(Ticket ticket, JSONObject request) throws Exception {
        String key = request.getString("asset");
        if (!key.matches("[A-Za-z0-9_-]{32}")) throw new IOException();
        byte[] encoded = exchange(ticket, request.getString("downloadToken"), null);
        Portraits.Image image = Portraits.decode(encoded);
        String result = new JSONObject().put("width", image.width()).put("height", image.height()).toString();
        synchronized (this) {
            check(ticket);
            if (staged.putIfAbsent(key, image) != null) throw new IOException();
        }
        return result;
    }

    private static void write(Path file, Portraits.Image image) throws IOException {
        try (FileOutputStream stream = new FileOutputStream(file.toFile())) {
            stream.write(image.bytes());
            stream.getFD().sync();
        }
    }

    private String create(Ticket ticket, JSONObject request) throws Exception {
        String first = request.getString("waiting"), second = request.getString("happy");
        final Portraits.Image waiting, happy;
        synchronized (this) {
            check(ticket);
            waiting = staged.get(first);
            happy = staged.get(second);
            if (waiting == null || happy == null) throw new IOException();
        }
        Path root = Files.createDirectories(Portraits.directory(app));
        String id = "custom-" + UUID.randomUUID().toString().replace("-", "");
        String result = new JSONObject().put("id", id).toString();
        Path pending = Files.createTempDirectory(root, ".new-");
        try {
            write(pending.resolve("waiting.rgba"), waiting);
            write(pending.resolve("happy.rgba"), happy);
            synchronized (this) {
                check(ticket);
                Files.move(pending, root.resolve(id), StandardCopyOption.ATOMIC_MOVE);
                staged.remove(first);
                staged.remove(second);
            }
            return result;
        } finally {
            Files.deleteIfExists(pending.resolve("waiting.rgba"));
            Files.deleteIfExists(pending.resolve("happy.rgba"));
            Files.deleteIfExists(pending);
        }
    }

    // A transfer URL is its own capability. Do not send the account or
    // session headers, follow redirects, or log request/response data.
    private byte[] exchange(Ticket ticket, String token, byte[] png) throws IOException {
        if (!token.matches("[A-Za-z0-9_-]{43}")) throw new IOException();
        HttpURLConnection connection = Endpoint.open("/v1/transfer/" + token);
        ScheduledFuture<?> timeout = null;
        try {
            synchronized (this) {
                check(ticket);
                transfer = connection;
            }
            int ms = (int)Math.max(1, Math.min(60_000, ticket.deadline - System.currentTimeMillis()));
            timeout = timer.schedule(connection::disconnect, ms, TimeUnit.MILLISECONDS);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(ms);
            connection.setReadTimeout(ms);
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestMethod(png == null ? "GET" : "PUT");
            if (png != null) {
                connection.setRequestProperty("Content-Type", "image/png");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(png.length);
                check(ticket);
                try (OutputStream out = connection.getOutputStream()) {
                    check(ticket);
                    out.write(png);
                }
            }
            check(ticket);
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) throw new IOException();
            check(ticket);
            if (png != null) return null;
            if (connection.getContentLengthLong() > MAX_BYTES) throw new IOException();
            try (InputStream input = connection.getInputStream()) {
                ByteArrayOutputStream result = new ByteArrayOutputStream();
                byte[] chunk = new byte[16384];
                for (int n; (n = input.read(chunk)) != -1;) {
                    check(ticket);
                    if (result.size() + n > MAX_BYTES) throw new IOException();
                    result.write(chunk, 0, n);
                }
                check(ticket);
                return result.toByteArray();
            }
        } finally {
            if (timeout != null) timeout.cancel(false);
            synchronized (this) { if (transfer == connection) transfer = null; }
            connection.disconnect();
        }
    }
}
