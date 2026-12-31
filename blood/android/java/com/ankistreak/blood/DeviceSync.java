package com.ankistreak.blood;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/** Only one active foreground peer. The network thread holds one incoming
 * packet in memory until the app authorizes installation on Platform.serial. */
final class DeviceSync {
    interface Events { boolean post(long id, String operation, String body); }
    interface Save { boolean write(); }

    private static ExecutorService worker(String name) {
        return new ThreadPoolExecutor(0, 1, 15, TimeUnit.SECONDS, new ArrayBlockingQueue<>(2),
            task -> new Thread(task, name));
    }
    private static final ExecutorService reads = worker("Device sync receive");
    private static final ExecutorService writes = worker("Device sync send");
    private final Events events;
    // No directory access during Activity startup or a headless refresh.
    private final Supplier<byte[]> root;
    private boolean foreground = true;
    private DeviceLink peer;
    private long epoch;
    private byte[] packet;

    DeviceSync(Supplier<byte[]> root, Events events) {
        this.root = root;
        this.events = events;
    }

    private native byte[] pack(byte[] root, byte[] manifest);
    private native long install(long id, byte[] root, byte[] manifest, byte[] frame, byte[] digest, byte[] settings);
    static native void finish(long files, boolean saved);

    synchronized boolean current(long id) { return peer != null && id == epoch && foreground; }

    synchronized void foreground(boolean visible) {
        foreground = visible;
        if (!visible) stop(epoch);
    }

    synchronized void stop(long id) {
        if (epoch != id) return;
        packet = null;
        DeviceLink previous = peer;
        peer = null;
        if (previous != null) previous.close();
    }

    private synchronized void failed(long id, String reason) {
        if (!current(id)) return;
        stop(id);
        events.post(id, reason, "");
    }

    synchronized void open(long id, DeviceLink link) {
        if (!foreground) {
            link.close();
            events.post(id, "lost", "");
            return;
        }
        stop(epoch);
        epoch = id;
        peer = link;
        try { reads.execute(() -> listen(id, link)); }
        catch (RejectedExecutionException full) { failed(id, "lost"); }
    }

    private void listen(long id, DeviceLink link) {
        try {
            if (!current(id)) return;
            String code = link.connect();
            if (!current(id) || !events.post(id, "check", code)) throw new IOException();
            while (current(id)) {
                byte[] frame = link.receive();
                if (frame[0] == 0) {
                    synchronized (this) {
                        if (!current(id)) return;
                        if (packet != null) throw new IOException();
                        packet = frame;
                    }
                    if (!events.post(id, "data", "")) throw new IOException();
                } else {
                    if (frame.length > 2 * 256 * 1024 + 128) throw new IOException();
                    String body = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(frame)).toString();
                    if (!current(id) || !events.post(id, "frame", body)) throw new IOException();
                }
            }
        } catch (IOException | RuntimeException error) { failed(id, "lost"); }
    }

    synchronized void send(long id, boolean images, byte[] body) {
        if (!current(id)) return;
        DeviceLink link = peer;
        try {
            writes.execute(() -> {
                if (!current(id)) return;
                try {
                    byte[] frame = images ? pack(root.get(), body) : body;
                    if (frame == null) { failed(id, "media"); return; }
                    if (current(id)) link.send(frame);
                } catch (IOException | RuntimeException error) { failed(id, "lost"); }
            });
        } catch (RejectedExecutionException full) { failed(id, "lost"); }
    }

    synchronized byte[] peek(long id) { return current(id) ? packet : null; }

    synchronized byte[] take(long id) {
        if (!current(id)) return null;
        byte[] frame = packet;
        packet = null;
        return frame;
    }

    boolean commit(long id, byte[] manifest, byte[] digest, byte[] settings, Save save) {
        byte[] frame = take(id);
        if (frame == null) return false;
        long files = install(id, root.get(), manifest, frame, digest, settings);
        if (files == 0) return false;
        boolean saved = false;
        try {
            saved = current(id) && save.write();
            return saved;
        } finally { finish(files, saved); }
    }
}
