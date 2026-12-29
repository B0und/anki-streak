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
    private final DeviceSync device;
    private final SharedPreferences store;
    private final String pixelCheck;

    Platform(Context context) {
        app = context.getApplicationContext();
        activity = context instanceof MainActivity main ? main : null;
        account = new Account(app);
        device = new DeviceSync(bytes(app.getNoBackupFilesDir().getAbsolutePath()), this::deviceEvent);
        store = app.getSharedPreferences("blood", Context.MODE_PRIVATE);
        pixelCheck = BuildConfig.DEBUG && activity != null &&
            "pixels".equals(activity.getIntent().getStringExtra("bloodJourney"))
            ? java.util.UUID.randomUUID().toString() : "";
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
            .put("dark", (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        if (state) data.put("settings", store.getString("state", "")).put("background", activity == null)
            .put("account", account.present()).put("origin", Endpoint.ORIGIN);
        if (state && !pixelCheck.isEmpty()) data.put("pixelCheck", pixelCheck);
        if (state && !store.contains("state")) {
            SharedPreferences old = app.getSharedPreferences("anki-streak-settings", Context.MODE_PRIVATE);
            SharedPreferences widget = app.getSharedPreferences("anki-streak-widget", Context.MODE_PRIVATE);
            if (!old.getAll().isEmpty() || !widget.getAll().isEmpty()) {
                data.put("previous", new JSONObject(old.getAll()).put("widget", new JSONObject(widget.getAll()))
                    .put("directory", app.getNoBackupFilesDir().getAbsolutePath()).toString());
            }
        }
        if (sizes) data.put("widgets", Widgets.sizes(app))
            .put("widgetDensity", Math.round(app.getResources().getDisplayMetrics().density * 1000));
        return bytes(data.toString());
    }

    private byte[] message(String name) { return signal(bytes(name), null); }

    void attach() {
        serial.execute(() -> {
            active = this;
            if (!pixelCheck.isEmpty()) Log.i("BloodWidget", "begin");
            activity.deliver(message("start"));
            if (!pixelCheck.isEmpty()) redraw(app, () -> {});
        });
    }

    void detach() {
        device.foreground(false);
        account.media.foreground(false);
        serial.execute(() -> {
            account.cancel();
            if (active == this) active = null;
        });
    }

    void actionError(String op) { activity.deliver(signal(bytes("actionError"), bytes(op))); }

    void event(String name) { event(name, null); }

    void event(String name, String argument) {
        if (name.equals("pause") || name.equals("resume")) {
            boolean visible = name.equals("resume");
            device.foreground(visible);
            account.media.foreground(visible);
        }
        serial.execute(() -> {
            if (active != this) return;
            activity.deliver(signal(bytes(name), argument == null ? null : bytes(argument)));
            if (name.equals("pause")) account.stopPolling();
        });
    }

    private boolean deviceEvent(long id, String operation, String body) {
        if (active != this || activity == null) return false;
        try {
            return activity.deliver(bytes(new JSONObject().put("event", "device").put("id", id)
                .put("clock", time()).put("op", operation).put("body", body).toString()));
        } catch (JSONException error) { return false; }
    }

    byte[] peekDevice(long id) { return device.peek(id); }

    private boolean saveSettings(String settings) {
        String previous = store.getString("state", null);
        if (store.edit().putString("state", settings).commit()) return true;
        // SharedPreferences can change its memory cache even if the disk write failed.
        store.edit().putString("state", previous).apply();
        return false;
    }

    private boolean installSetup(String body, boolean file) throws JSONException {
        JSONObject commit = new JSONObject(body);
        String settings = commit.getString("settings");
        long id = commit.getLong("id");
        byte[] digest = bytes(commit.getString("digest"));
        if (file) return activity != null && activity.studio.commit(id, digest, () -> saveSettings(settings));
        return device.commit(id, bytes(commit.getString("manifest")), digest, () -> saveSettings(settings));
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
            case "assetRoot" -> { return bytes(app.getNoBackupFilesDir().getAbsolutePath()); }
            case "deviceOpen" -> {
                if (!DeviceLink.valid(body)) return null;
                if (Build.VERSION.SDK_INT >= 37 &&
                        app.checkSelfPermission(Manifest.permission.ACCESS_LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED) {
                    deviceEvent(id, "permission", "");
                    activity.open("devicePermission", "", null);
                } else device.open(id, new DeviceLink(body));
            }
            case "deviceSend", "deviceFiles" -> device.send(id, op.equals("deviceFiles"), data);
            case "deviceDrop" -> device.take(id);
            case "deviceStop" -> device.stop(id);
            case "dropDocument" -> { if (activity != null) activity.studio.drop(Long.parseLong(body)); }
            case "saveDevice", "saveImport" -> {
                if (!installSetup(body, op.equals("saveImport"))) return null;
                redraw(app, () -> {});
            }
            case "api", "poll", "disconnect" -> account.request(op, new JSONObject(body), callback);
            case "credential" -> account.credential(activity, body, callback);
            case "media" -> account.media.request(data, callback);
            case "studio" -> {
                if (activity == null || id == 0) return null;
                activity.studio.request(id, body, callback);
            }
            case "clear" -> account.clear();
            case "save" -> {
                if (!saveSettings(body)) return null;
                if (activity != null) redraw(app, () -> {});
            }
            case "schedule" -> RefreshJob.schedule(app, body.equals("on"));
            case "notify" -> { return bytes(notify(body) ? "posted" : "blocked"); }
            case "pin" -> {
                JSONObject pin = new JSONObject(body);
                activity.open(op, pin.getString("size"), Widgets.preview(app, pin, message("widget")));
            }
            case "notifyPermission", "open", "share", "copy", "scanDevice", "pasteDevice" -> activity.open(op, body, null);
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
