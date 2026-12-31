package com.ankistreak.blood;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.os.PersistableBundle;
import android.provider.DocumentsContract;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** Only explicit local Studio requests reach this adapter. The render and
 * document worker never blocks the UI, widget publisher or Anki reader. */
final class Studio {
    private static final ScheduledExecutorService files = Executors.newSingleThreadScheduledExecutor();
    private static final int PICK = 31;
    private static final String PNG = "image/png", STYLE = "application/octet-stream";
    private final MainActivity activity;
    private final File cache;
    private Pending pending;
    volatile boolean resumed;

    private record Pending(long id, byte[] output, Account.Reply reply) {}
    private long review, dropped;
    private byte[] document;

    private static native int limit();
    private static native boolean valid(byte[] file);
    private static native byte[] exportDesign(byte[] root, byte[] style);
    private static native long installDesign(byte[] root, byte[] file, byte[] digest, byte[] settings);

    private synchronized boolean retain(long id, byte[] bytes) {
        if (id <= dropped || id < review) return false;
        review = id;
        document = bytes;
        return true;
    }

    synchronized byte[] peek(long id) { return review == id ? document : null; }

    synchronized void drop(long id) {
        dropped = Math.max(dropped, id);
        if (review == id) { review = 0; document = null; }
    }

    boolean commit(long id, byte[] digest, byte[] settings, DeviceSync.Save save) {
        byte[] bytes = peek(id);
        if (bytes == null) return false;
        drop(id);
        long handle = installDesign(root(), bytes, digest, settings);
        if (handle == 0) return false;
        boolean saved = false;
        try {
            saved = save.write();
            return saved;
        } finally { DeviceSync.finish(handle, saved); }
    }

    Studio(MainActivity activity) {
        this.activity = activity;
        cache = new File(activity.getCacheDir(), "studio");
        files.execute(() -> {
            try { StudioFiles.prune(cache, StudioFiles.CAPACITY); }
            catch (IOException ignored) { /* Staging will retry before allocating a new file. */ }
        });
    }

    private byte[] root() {
        return activity.getNoBackupFilesDir().getAbsolutePath().getBytes(StandardCharsets.UTF_8);
    }

    void request(long id, String body, Account.Reply reply) {
        files.execute(() -> {
            if (!resumed) { reply.send(0, "", "cancelled"); return; }
            try {
                JSONObject request = new JSONObject(body);
                String action = request.getString("action");
                String text = request.optString("text");
                switch (action) {
                    case "openDesign" -> pick(id, reply, text, null, null);
                    case "copyText" -> ui(reply, () -> copy(ClipData.newPlainText(activity.getString(R.string.name), text)));
                    case "saveDesign", "sendDesign" -> {
                        byte[] bytes = exportDesign(root(), request.getString("style").getBytes(StandardCharsets.UTF_8));
                        if (bytes == null) throw new IOException();
                        output(reply, action, text, STYLE, bytes);
                    }
                    case "copyImage", "saveImage", "sendImage", "postX" -> {
                        byte[] bytes = Snapshot.export(activity, request.getString("frame").getBytes(StandardCharsets.UTF_8),
                            Math.toIntExact(request.getLong("width")), Math.toIntExact(request.getLong("height")),
                            request.getBoolean("widget"));
                        output(reply, action, text, PNG, bytes);
                    }
                    default -> reply.send(0, "", "invalid");
                }
            } catch (Exception failure) { reply.send(0, "", "unavailable"); }
        });
    }

    private void ui(Account.Reply reply, Runnable action) {
        activity.runOnUiThread(() -> {
            if (!resumed || activity.isFinishing() || activity.isDestroyed() || pending != null) {
                reply.send(0, "", "cancelled");
                return;
            }
            try {
                action.run();
                if (pending == null) reply.send(200, "", "");
            } catch (RuntimeException unavailable) { reply.send(0, "", "unavailable"); }
        });
    }

    private void copy(ClipData clip) {
        PersistableBundle extras = new PersistableBundle();
        extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
        clip.getDescription().setExtras(extras);
        activity.getSystemService(ClipboardManager.class).setPrimaryClip(clip);
    }

    private static String filename(String type) {
        return STYLE.equals(type) ? "Anki-Streak.ankistyle" : "Anki-Streak.png";
    }

    private void output(Account.Reply reply, String action, String text, String type, byte[] bytes) throws IOException {
        if ("saveImage".equals(action) || "saveDesign".equals(action)) {
            pick(0, reply, text, type, bytes);
            return;
        }
        File item = StudioFiles.stage(cache, STYLE.equals(type), bytes);
        files.schedule(item::delete, StudioFiles.LIFETIME, TimeUnit.MILLISECONDS);
        Uri uri = StudioProvider.getUriForFile(activity, activity.getPackageName() + ".studio", item, filename(type));
        ui(reply, () -> {
            ClipData clip = ClipData.newUri(activity.getContentResolver(), filename(type), uri);
            if ("copyImage".equals(action)) { copy(clip); return; }
            Intent send = new Intent(Intent.ACTION_SEND).setType(type)
                .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(clip);
            if (PNG.equals(type)) send.putExtra(Intent.EXTRA_TEXT, text);
            if ("postX".equals(action)) {
                try {
                    activity.startActivity(new Intent(send).setPackage("com.twitter.android"));
                    return;
                } catch (ActivityNotFoundException | SecurityException absent) { /* Offer the system chooser. */ }
            }
            activity.startActivity(Intent.createChooser(send, null));
        });
    }

    private void pick(long id, Account.Reply reply, String title, String type, byte[] output) {
        ui(reply, () -> {
            Intent intent = new Intent(output == null ? Intent.ACTION_OPEN_DOCUMENT : Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                .setType(output == null ? "*/*" : type)
                .putExtra(Intent.EXTRA_TITLE, output == null ? title : filename(type));
            activity.startActivityForResult(intent, PICK);
            pending = new Pending(id, output, reply);
        });
    }

    boolean result(int code, int status, Intent data) {
        if (code != PICK) return false;
        Pending job = pending;
        pending = null;
        if (job == null) return true;
        if (status != Activity.RESULT_OK) {
            job.reply.send(0, "", "cancelled");
            return true;
        }
        Uri uri = data == null ? null : data.getData();
        int grant = job.output == null ? Intent.FLAG_GRANT_READ_URI_PERMISSION : Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || (data.getFlags() & grant) == 0) {
            job.reply.send(0, "", "invalid");
            return true;
        }
        files.execute(() -> document(job, uri));
        return true;
    }

    private void document(Pending job, Uri uri) {
        try {
            if (!DocumentsContract.isDocumentUri(activity, uri)) throw new IllegalArgumentException();
            ContentResolver resolver = activity.getContentResolver();
            if (job.output == null) {
                byte[] raw;
                try (InputStream stream = resolver.openInputStream(uri)) {
                    if (stream == null) throw new IOException();
                    raw = StudioFiles.read(stream, limit());
                }
                if (!valid(raw)) throw new IllegalArgumentException();
                if (retain(job.id, raw)) job.reply.send(200, "document", "");
                else job.reply.send(0, "", "cancelled");
            } else {
                try (OutputStream stream = resolver.openOutputStream(uri, "wt")) {
                    if (stream == null) throw new IOException();
                    stream.write(job.output);
                }
                job.reply.send(200, "", "");
            }
        } catch (IllegalArgumentException invalid) { job.reply.send(0, "", "invalid"); }
        catch (IOException | RuntimeException unavailable) { job.reply.send(0, "", "unavailable"); }
    }
}
