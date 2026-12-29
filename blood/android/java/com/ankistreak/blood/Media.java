package com.ankistreak.blood;

import android.content.Context;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A single worker owns the Blood staging handle. Cancellation invalidates an
 * in-flight operation immediately, then disposes its assets on that worker. */
final class Media {
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Context app;
    private volatile long generation;
    private boolean foreground = true;
    private String session;
    private long staging;
    private HttpURLConnection transfer;

    Media(Context app) { this.app = app; }

    private native long open(long generation, byte[] session, byte[] directory);
    private native void close(long staging);
    private native byte[] run(long staging, byte[] request, boolean diagnose);

    synchronized void foreground(boolean visible) {
        foreground = visible;
        if (!visible) drop();
    }

    synchronized void bind(String id) {
        if (!foreground || id.equals(session)) return;
        drop();
        session = id;
    }

    synchronized void drop() {
        generation++;
        session = null;
        HttpURLConnection previous = transfer;
        transfer = null;
        if (previous != null) Network.cancel(previous);
        worker.execute(() -> {
            if (staging != 0) close(staging);
            staging = 0;
        });
    }

    synchronized void request(byte[] body, Account.Reply reply) {
        String bound = session;
        long epoch = generation;
        worker.execute(() -> {
            try {
                byte[] result = null;
                if (bound != null && current(epoch)) {
                    if (staging == 0) staging = open(epoch, bound.getBytes(StandardCharsets.UTF_8),
                        app.getNoBackupFilesDir().getAbsolutePath().getBytes(StandardCharsets.UTF_8));
                    if (staging != 0) result = run(staging, body, BuildConfig.DEBUG);
                }
                if (!current(epoch) || bound == null) reply.send(0, "", "expired");
                else if (result == null) reply.send(0, "", "unavailable");
                else reply.send(200, new String(result, StandardCharsets.UTF_8), "");
            } catch (RuntimeException failure) { reply.send(0, "", "unavailable"); }
        });
    }

    boolean current(long epoch) { return epoch == generation; }

    byte[] exchange(long epoch, long deadline, byte[] path, byte[] data) throws IOException {
        HttpURLConnection connection = Endpoint.open(new String(path, StandardCharsets.UTF_8));
        try {
            synchronized (this) {
                if (!current(epoch)) throw new IOException();
                transfer = connection;
            }
            return Network.transfer(connection, deadline, data, () -> current(epoch));
        } finally {
            synchronized (this) { if (transfer == connection) transfer = null; }
            connection.disconnect();
        }
    }

    byte[] preview(byte[] request, int width, int height) throws IOException {
        return Snapshot.preview(app, request, width, height);
    }
}
