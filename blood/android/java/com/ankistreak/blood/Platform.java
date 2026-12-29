package com.ankistreak.blood;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.util.Log;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** System I/O for the Blood request queue. Only the serial executor may change
 * persisted state, start a headless refresh, or publish a RemoteViews snapshot. */
final class Platform {
    static { System.loadLibrary("streak"); }

    private static final ExecutorService serial = Executors.newSingleThreadExecutor();
    private static final ExecutorService reads = Executors.newSingleThreadExecutor();
    // The provider worker checks ownership before and after each slow query.
    // Only the serial worker is allowed to change this reference.
    private static volatile Platform active;
    private final Context app;
    private final MainActivity activity;
    private final Account account;
    private final Updates updates;
    private final SharedPreferences store;

    Platform(Context context) {
        app = context.getApplicationContext();
        activity = context instanceof MainActivity main ? main : null;
        account = new Account(app);
        updates = new Updates(app);
        store = app.getSharedPreferences("blood", Context.MODE_PRIVATE);
    }

    private native void background(byte[] reason);
    private native byte[] signal(byte[] event, byte[] reason);
    private native byte[] dispatch(byte[] request);
    private native byte[] reply(long id, int status, byte[] body, byte[] error);

    private static byte[] bytes(String text) { return text.getBytes(StandardCharsets.UTF_8); }

    private JSONObject time() throws JSONException {
        long at = System.currentTimeMillis();
        TimeZone zone = TimeZone.getDefault();
        return new JSONObject().put("at", at).put("zone", zone.getID()).put("offset", zone.getOffset(at))
            .put("changes", store.getLong("zoneChanges", 0));
    }

    byte[] clock() throws JSONException { return bytes(time().toString()); }

    byte[] facts(boolean state, boolean sizes) throws JSONException {
        Configuration config = app.getResources().getConfiguration();
        JSONObject data = new JSONObject().put("clock", time()).put("access", Provider.access(app))
            .put("ru", "ru".equals(config.getLocales().get(0).getLanguage()))
            .put("version", BuildConfig.VERSION_NAME)
            .put("dark", (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        if (state) data.put("settings", store.getString("state", "")).put("background", activity == null)
            .put("account", account.present()).put("origin", Endpoint.ORIGIN);
        if (state && !store.contains("state")) {
            SharedPreferences old = app.getSharedPreferences("anki-streak-settings", Context.MODE_PRIVATE);
            SharedPreferences widget = app.getSharedPreferences("anki-streak-widget", Context.MODE_PRIVATE);
            if (!old.getAll().isEmpty() || !widget.getAll().isEmpty()) {
                data.put("previous", new JSONObject(old.getAll()).put("widget", new JSONObject(widget.getAll()))
                    .put("directory", app.getNoBackupFilesDir().getAbsolutePath()).toString());
            }
        }
        if (sizes) data.put("widgets", Widgets.sizes(app));
        return bytes(data.toString());
    }

    private byte[] message(String name) { return signal(bytes(name), null); }

    void attach() {
        serial.execute(() -> {
            active = this;
            activity.deliver(message("start"));
        });
    }

    void detach() {
        account.media.foreground(false);
        serial.execute(() -> {
            account.cancel();
            if (active == this) active = null;
        });
    }

    void actionError(String op) { activity.deliver(signal(bytes("actionError"), bytes(op))); }

    void event(String name) { event(name, null); }

    void event(String name, String argument) {
        if (name.equals("pause")) account.media.foreground(false);
        else if (name.equals("resume")) account.media.foreground(true);
        serial.execute(() -> {
            if (active != this) return;
            activity.deliver(signal(bytes(name), argument == null ? null : bytes(argument)));
            if (name.equals("pause")) account.stopPolling();
        });
    }

    static void redraw(Context context, Runnable done) { refresh(context, null, done); }

    static void refresh(Context context, String reason, Runnable done) {
        serial.execute(() -> {
            try {
                Platform host = active != null ? active : new Platform(context.getApplicationContext());
                if (Intent.ACTION_TIMEZONE_CHANGED.equals(reason)) {
                    long next = host.store.getLong("zoneChanges", 0) + 1;
                    host.store.edit().putLong("zoneChanges", next).apply();
                }
                if (reason != null && (active == null || !host.activity.deliver(host.signal(bytes("refresh"), bytes(reason))))) {
                    if (host.activity != null) host = new Platform(context.getApplicationContext());
                    host.background(bytes(reason));
                }
                Widgets.update(host.app, host.message("widget"));
            } catch (Exception failure) {
                Log.w("AnkiStreak", "Widget refresh unavailable", failure);
            } finally { done.run(); }
        });
    }

    private boolean notify(String body) throws JSONException {
        if (Build.VERSION.SDK_INT >= 33 &&
            app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        JSONObject note = new JSONObject(body);
        NotificationManager manager = app.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return false;
        manager.createNotificationChannel(new NotificationChannel("study", app.getString(R.string.name),
            NotificationManager.IMPORTANCE_DEFAULT));
        if (manager.getNotificationChannel("study").getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        manager.notify(1, new Notification.Builder(app, "study")
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(note.getString("title")).setContentText(note.getString("text"))
            .setContentIntent(launch(app)).setAutoCancel(true).build());
        return true;
    }

    static PendingIntent launch(Context context) {
        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE);
    }

    void post(byte[] request, boolean read) {
        if (request == null) {
            account.media.drop();
            return;
        }
        (read ? reads : serial).execute(() -> {
            if (active != this) return;
            byte[] result = dispatch(request);
            if (result != null && active == this) activity.deliver(result);
        });
    }

    // Synchronous I/O for the Blood worker. Asynchronous operations acknowledge
    // submission here and deliver their actual result through reply().
    byte[] execute(long id, byte[] operation, byte[] data) throws Exception {
        String op = new String(operation, StandardCharsets.UTF_8);
        String body = new String(data, StandardCharsets.UTF_8);
        Account.Reply callback = (status, result, error) -> {
            if (active == this) activity.deliver(reply(id, status, bytes(result), bytes(error)));
        };
        switch (op) {
            case "api", "poll", "disconnect" -> account.request(op, new JSONObject(body), callback);
            case "credential" -> account.credential(activity, body, callback);
            case "media" -> account.media.request(data, callback);
            case "clear" -> account.clear();
            case "save" -> {
                if (!store.edit().putString("state", body).commit()) return null;
                if (activity != null) redraw(app, () -> {});
            }
            case "schedule" -> RefreshJob.schedule(app, body.equals("on"));
            case "updateConfig" -> updates.setAutomatic(body.equals("on"));
            case "updateCheck" -> {
                boolean requested = new JSONObject(body).optBoolean("auto", true);
                updates.tasks.execute(() -> {
                    try {
                        JSONObject release = updates.checkRelease();
                        if (release == null) callback.send(200, "current", "");
                        else {
                            release.put("auto", requested && updates.allowDownload());
                            callback.send(200, release.toString(), "");
                        }
                    } catch (Exception failure) {
                        callback.send(0, "", "unavailable");
                    }
                });
            }
            case "updatePrepare", "updateInstall" -> {
                JSONObject request = new JSONObject(body);
                String version = request.getString("version");
                String digest = request.getString("digest");
                long size = request.getLong("size");
                boolean prepareOnly = op.equals("updatePrepare");
                updates.tasks.execute(() -> {
                    try {
                        File apk = updates.prepare(version, digest, size, prepareOnly, sample -> {
                            if (active != this || activity == null) return;
                            try {
                                sample.put("id", id);
                                activity.deliver(signal(bytes("updateProgress"), bytes(sample.toString())));
                            } catch (JSONException ignored) {}
                        });
                        if (prepareOnly) {
                            callback.send(200, "prepared", "");
                            return;
                        }
                        if (activity == null) {
                            callback.send(0, "", "unavailable");
                            return;
                        }
                        if (!app.getPackageManager().canRequestPackageInstalls()) {
                            activity.requestInstallPermission();
                            callback.send(200, "permission", "");
                            return;
                        }
                        activity.launchInstaller(apk, ok -> callback.send(
                            ok ? 200 : 0, ok ? "ready" : "", ok ? "" : "unavailable"));
                    } catch (Exception failure) {
                        callback.send(0, "", "unavailable");
                    }
                });
            }
            case "notify" -> { return bytes(notify(body) ? "posted" : "blocked"); }
            case "pin" -> {
                JSONObject pin = new JSONObject(body);
                activity.open(op, pin.getString("size"), Widgets.preview(app, pin, message("widget")));
            }
            case "notifyPermission", "open", "share", "copy" -> activity.open(op, body, null);
            case "decks", "cards" -> {
                try {
                    String access = Provider.access(app);
                    if (!access.equals("ready")) return bytes(access);
                    return bytes(op.equals("cards") ? Provider.cards(app, body) : Provider.decks(app));
                } catch (SecurityException denied) { return bytes("permission"); }
                catch (IllegalArgumentException unknown) { return bytes("unsupported"); }
            }
            default -> { return null; }
        }
        return new byte[0];
    }
}
