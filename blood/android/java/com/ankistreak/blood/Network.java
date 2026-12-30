package com.ankistreak.blood;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** Use Android TLS and fixed origins. Only the JSON path receives credentials. */
final class Network {
    private static final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();

    record Response(int status, byte[] data) {
        String text() { return new String(data, StandardCharsets.UTF_8); }
    }

    static void cancel(HttpURLConnection connection) { timer.execute(connection::disconnect); }

    static Response json(HttpURLConnection connection, String method, String body,
                         String session, String token, boolean polling) throws IOException {
        byte[] data = body.getBytes(StandardCharsets.UTF_8);
        if (data.length > 32 * 1024) return new Response(400, new byte[0]);
        connection.setRequestProperty("Accept", "application/json");
        if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
        if (!session.isEmpty()) connection.setRequestProperty("x-agent-session", session);
        return send(connection, method, data, "application/json", polling ? 45_000 : 12_000,
            4 * 1024 * 1024, () -> true);
    }

    static Response claim(HttpURLConnection connection, String token, BooleanSupplier live) throws IOException {
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Authorization", "Bearer " + token);
        var timeout = timer.schedule(connection::disconnect, 12, TimeUnit.SECONDS);
        try {
            return send(connection, "POST", "{}".getBytes(StandardCharsets.UTF_8), "application/json",
                12_000, 4096, live);
        } finally { timeout.cancel(false); }
    }

    static byte[] transfer(HttpURLConnection connection, long deadline, byte[] png,
                           BooleanSupplier active) throws IOException {
        int ms = (int)Math.max(1, Math.min(60_000, deadline - System.currentTimeMillis()));
        var timeout = timer.schedule(connection::disconnect, ms, TimeUnit.MILLISECONDS);
        try {
            Response response = send(connection, png == null ? "GET" : "PUT", png, "image/png",
                ms, png == null ? 2 * 1024 * 1024 : 0, () -> active.getAsBoolean() && System.currentTimeMillis() < deadline);
            if (response.status < 200 || response.status >= 300) throw new IOException();
            return response.data;
        } finally { timeout.cancel(false); }
    }

    private static Response send(HttpURLConnection connection, String method, byte[] data,
                                 String type, int timeout, int limit, BooleanSupplier live) throws IOException {
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(Math.min(10_000, timeout));
        connection.setReadTimeout(timeout);
        connection.setRequestProperty("Accept-Encoding", "identity");
        connection.setRequestMethod(method);
        if (!live.getAsBoolean()) throw new IOException();
        if (data != null && data.length > 0) {
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", type);
            connection.setFixedLengthStreamingMode(data.length);
            try (OutputStream out = connection.getOutputStream()) {
                if (!live.getAsBoolean()) throw new IOException();
                out.write(data);
            }
        }
        if (!live.getAsBoolean()) throw new IOException();
        int status = connection.getResponseCode();
        if (limit == 0) return new Response(status, new byte[0]);
        if (connection.getContentLengthLong() > limit) throw new IOException();
        InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
        return new Response(status, stream == null ? new byte[0] : readBounded(stream, limit, live));
    }

    static byte[] readBounded(InputStream stream, int limit, BooleanSupplier live) throws IOException {
        try (InputStream input = stream; ByteArrayOutputStream result = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[16384];
            for (int n; (n = input.read(chunk)) != -1;) {
                if (!live.getAsBoolean() || n > limit - result.size()) throw new IOException();
                result.write(chunk, 0, n);
            }
            return result.toByteArray();
        }
    }
}
