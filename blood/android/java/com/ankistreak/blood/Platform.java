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
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/** System I/O for the Blood request queue. Foreground operations and headless
 * refreshes share the storage lock when publishing preferences. */
final class Platform {
    static { System.loadLibrary("streak"); }

    private static final ExecutorService serial = Executors.newSingleThreadExecutor();
    private static final ExecutorService reads = Executors.newSingleThreadExecutor();
    // Headless widget/clock work must never sit in front of the foreground
    // start event on the serial queue. Storage writes from these workers are
    // dropped if a foreground instance attached or saved in the meantime.
    private static final ExecutorService background = Executors.newSingleThreadExecutor();
    private static final Object storage = new Object();
    private static final Object delivery = new Object();
    private static final AtomicLong foregroundWrites = new AtomicLong();
    // The provider worker checks ownership before and after each slow query.
    // Only the serial worker is allowed to change this reference.
    private static volatile Platform active;
    // Set under delivery before the start event is queued so refresh events
    // cannot overtake it and pre-start model requests can be discarded.
    private volatile boolean started;
    // Owned by serial. A cold pairing link must wait for a successful start,
    // including the case where the first start delivery has to be retried.
    private String pendingDeviceLink;
    private final Context app;
    private final MainActivity activity;
    private final Account account;
    private final Updates updates;
    private final DeviceSync device;
    private final SharedPreferences store;
    private final long writeEpoch;
    private final String pixelCheck;

    Platform(Context context) {
        app = context.getApplicationContext();
        activity = context instanceof MainActivity main ? main : null;
        account = new Account(app);
        updates = new Updates(app);
        device = new DeviceSync(() -> bytes(app.getNoBackupFilesDir().getAbsolutePath()), this::deviceEvent);
        store = app.getSharedPreferences("blood", Context.MODE_PRIVATE);
        writeEpoch = foregroundWrites.get();
        pixelCheck = BuildConfig.DEBUG && activity != null &&
            "pixels".equals(activity.getIntent().getStringExtra("bloodJourney"))
            ? java.util.UUID.randomUUID().toString() : "";
    }

    private native void background(byte[] reason);
    private native byte[] signal(byte[] event, byte[] reason);
    private native byte[] dispatch(byte[] request);
    private native byte[] reply(long id, int status, byte[] body, byte[] error);
    private static native byte[] remapPins(byte[] settings, byte[] trigger);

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
        String access;
        try {
            access = Provider.access(app);
        } catch (Throwable failure) {
            Log.w("AnkiStreak", "Provider access unavailable", failure);
            access = "unavailable";
        }
        JSONObject data = new JSONObject().put("clock", time()).put("access", access)
            .put("ru", "ru".equals(config.getLocales().get(0).getLanguage()))
            .put("version", BuildConfig.VERSION_NAME)
            .put("dark", (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        if (state) {
            String settings;
            try {
                settings = store.getString("state", "");
            } catch (Throwable failure) {
                Log.w("AnkiStreak", "Saved preferences unavailable", failure);
                settings = "";
            }
            boolean signedIn = false;
            try {
                signedIn = account.present();
            } catch (Throwable failure) {
                Log.w("AnkiStreak", "Account state unavailable", failure);
            }
            data.put("settings", settings).put("background", activity == null)
                .put("account", signedIn).put("origin", Endpoint.ORIGIN);
            if (!pixelCheck.isEmpty()) data.put("pixelCheck", pixelCheck);
        }
        if (state && !store.contains("state")) {
            try {
                SharedPreferences old = app.getSharedPreferences("anki-streak-settings", Context.MODE_PRIVATE);
                SharedPreferences widget = app.getSharedPreferences("anki-streak-widget", Context.MODE_PRIVATE);
                if (!old.getAll().isEmpty() || !widget.getAll().isEmpty()) {
                    data.put("previous", new JSONObject(old.getAll()).put("widget", new JSONObject(widget.getAll()))
                        .put("directory", app.getNoBackupFilesDir().getAbsolutePath()).toString());
                }
            } catch (Throwable failure) {
                Log.w("AnkiStreak", "Legacy preferences unavailable", failure);
            }
        }
        if (sizes) {
            try {
                data.put("widgetDensity", Math.round(app.getResources().getDisplayMetrics().density * 1000));
                data.put("widgets", Widgets.sizes(app));
            } catch (Throwable failure) {
                Log.w("AnkiStreak", "Widget dimensions unavailable", failure);
                data.put("widgets", new JSONArray());
            }
        }
        return bytes(data.toString());
    }

    private byte[] message(String name) { return signal(bytes(name), null); }

    void attach() {
        serial.execute(() -> {
            active = this;
            if (!pixelCheck.isEmpty()) Log.i("BloodWidget", "begin");
            deliverStart(0);
        });
    }

    private void deliverStart(int attempt) {
        if (active != this) return;
        byte[] start = message("start");
        boolean delivered = false;
        synchronized (delivery) {
            if (start != null && start.length > 0) {
                started = true;
                delivered = activity.deliver(start);
                if (!delivered) started = false;
            }
        }
        if (delivered) {
            if (pendingDeviceLink != null) {
                String link = pendingDeviceLink;
                pendingDeviceLink = null;
                activity.deliver(signal(bytes("deviceLink"), bytes(link)));
            }
            if (!pixelCheck.isEmpty()) redraw(app, () -> {});
            return;
        }
        Log.w("AnkiStreak", "Start event was not delivered (attempt " + (attempt + 1) + ", "
            + (start == null ? "null" : start.length + " bytes") + ")");
        if (attempt < 2) new Handler(Looper.getMainLooper()).postDelayed(
            () -> serial.execute(() -> deliverStart(attempt + 1)), 250);
        else pendingDeviceLink = null;
    }

    void detach() {
        device.foreground(false);
        account.media.foreground(false);
        serial.execute(() -> {
            pendingDeviceLink = null;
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
            if (!started && !name.equals("pause")) {
                if (name.equals("deviceLink")) pendingDeviceLink = argument;
                return;
            }
            activity.deliver(signal(bytes(name), argument == null ? null : bytes(argument)));
            if (name.equals("pause")) account.stopPolling();
        });
    }

    private boolean deviceEvent(long id, String operation, String body) {
        if (active != this || !started || activity == null) return false;
        try {
            return activity.deliver(bytes(new JSONObject().put("event", "device").put("id", id)
                .put("clock", time()).put("op", operation).put("body", body).toString()));
        } catch (JSONException error) { return false; }
    }

    byte[] peekDevice(long id) { return device.peek(id); }

    // Called with storage held, including the final step of a media install.
    private boolean saveSettings(String settings) {
        String previous;
        try {
            previous = store.getString("state", null);
        } catch (ClassCastException invalid) {
            // Startup treats a non-string value as missing. Let the next save repair it.
            previous = null;
        }
        if (store.edit().putString("state", settings).commit()) {
            if (activity != null) foregroundWrites.incrementAndGet();
            return true;
        }
        // SharedPreferences can change its memory cache even if the disk write failed.
        store.edit().putString("state", previous).apply();
        return false;
    }

    private boolean installSetup(String body, boolean file) throws JSONException {
        if (activity == null) return false;
        JSONObject commit = new JSONObject(body);
        String settings = commit.getString("settings");
        long id = commit.getLong("id");
        byte[] digest = bytes(commit.getString("digest"));
        DeviceSync.Save save = () -> {
            synchronized (storage) {
                if (active != this || !started || (!file && !device.current(id))) return false;
                return saveSettings(settings);
            }
        };
        if (file) return activity.studio.commit(id, digest, bytes(settings), save);
        return device.commit(id, bytes(commit.getString("manifest")), digest, bytes(settings), save);
    }

    // The provider queues this before refresh on the same executor. Only an
    // explicit deletion or restore can retire a pin. Size queries can fail.
    static void widgetsChanged(Context context, String trigger, int[] restored) {
        background.execute(() -> {
            try {
                boolean stored = true;
                if (!trigger.isEmpty()) {
                    Platform host = active;
                    if (host == null) host = new Platform(context.getApplicationContext());
                    synchronized (storage) {
                        String state = host.store.getString("state", "");
                        byte[] changed = remapPins(bytes(state), bytes(trigger));
                        if (changed != null && !host.saveSettings(new String(changed, StandardCharsets.UTF_8))) {
                            stored = false;
                            Log.w("AnkiStreak", "Widget assignment update failed");
                        }
                    }
                }
                Platform attached = active;
                if (attached != null) attached.event("widgets", trigger);
                if (stored && restored != null) Widgets.restored(context, restored);
            } catch (RuntimeException failure) {
                Log.w("AnkiStreak", "Widget changes unavailable", failure);
            }
        });
    }

    static void redraw(Context context, Runnable done) { refresh(context, null, done); }

    static void refresh(Context context, String reason, Runnable done) {
        background.execute(() -> {
            try {
                Platform host = active;
                if (Intent.ACTION_TIMEZONE_CHANGED.equals(reason)) {
                    if (host == null) host = new Platform(context.getApplicationContext());
                    long next = host.store.getLong("zoneChanges", 0) + 1;
                    host.store.edit().putLong("zoneChanges", next).apply();
                }
                boolean delivered = false;
                Platform attached = host != null && host.activity != null ? host : null;
                if (reason != null && attached != null) {
                    synchronized (delivery) {
                        if (attached.started && active == attached) {
                            byte[] event = attached.signal(bytes("refresh"), bytes(reason));
                            delivered = event != null && event.length > 0 && attached.activity.deliver(event);
                        }
                    }
                }
                if (reason != null && !delivered && attached == null) {
                    host = new Platform(context.getApplicationContext());
                    host.background(bytes(reason));
                }
                if (host == null) host = new Platform(context.getApplicationContext());
                Widgets.update(host.app, host.message("widget"));
            } catch (Throwable failure) {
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
            if (active != this || !started) return;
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
                synchronized (storage) {
                    // A headless refresh may have started before the Activity
                    // attached. Never let its stale model replace foreground
                    // preferences or edits made while it was running.
                    if (activity == null && (active != null || foregroundWrites.get() != writeEpoch)) {
                        return new byte[0];
                    }
                    if (!saveSettings(body)) return null;
                }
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
                activity.open(op, body, Widgets.preview(app, pin, signal(bytes("widget"), bytes("preview"))));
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
