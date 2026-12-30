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

/** System I/O for the Blood request queue. Only the serial executor may change
 * persisted state, start a headless refresh, or publish a RemoteViews snapshot. */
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
    private final Object primeLock = new Object();
    private byte[] primePayload;
    private final Context app;
    private final MainActivity activity;
    private final Account account;
    private final Updates updates;
    private final SharedPreferences store;
    private final long writeEpoch;

    Platform(Context context) {
        app = context.getApplicationContext();
        activity = context instanceof MainActivity main ? main : null;
        account = new Account(app);
        updates = new Updates(app);
        store = app.getSharedPreferences("blood", Context.MODE_PRIVATE);
        writeEpoch = foregroundWrites.get();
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

    private byte[] startForDelivery() {
        synchronized (primeLock) {
            if (primePayload != null) {
                try {
                    JSONObject data = new JSONObject(new String(primePayload, StandardCharsets.UTF_8));
                    data.put("event", "start").put("trigger", "").put("background", false);
                    try {
                        data.put("widgets", Widgets.sizes(app));
                    } catch (RuntimeException failure) {
                        Log.w("AnkiStreak", "Widget dimensions unavailable", failure);
                        data.put("widgets", new JSONArray());
                    }
                    return bytes(data.toString());
                } catch (JSONException failure) {
                    Log.w("AnkiStreak", "Start event unavailable", failure);
                }
            }
        }
        return message("start");
    }

    byte[] primeEvent(boolean refresh) {
        synchronized (primeLock) {
            if (!refresh && primePayload != null) return primePayload;
            // Without persisted state there is nothing to prime, and legacy
            // preference/portrait migration must stay on the serial worker.
            if (!store.contains("state")) {
                primePayload = null;
                return null;
            }
            try {
                primePayload = signal(bytes("start"), bytes("prime"));
                return primePayload;
            } catch (RuntimeException failure) {
                Log.w("AnkiStreak", "Initial state unavailable", failure);
                primePayload = null;
                return null;
            }
        }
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
            synchronized (storage) {
                active = this;
                foregroundWrites.incrementAndGet();
            }
            deliverStart(0);
        });
    }

    private void deliverStart(int attempt) {
        if (active != this) return;
        byte[] start = startForDelivery();
        boolean delivered = false;
        synchronized (delivery) {
            if (start != null && start.length > 0) {
                started = true;
                delivered = activity.deliver(start);
                if (!delivered) started = false;
            }
        }
        if (delivered) return;
        Log.w("AnkiStreak", "Start event was not delivered (attempt " + (attempt + 1) + ", "
            + (start == null ? "null" : start.length + " bytes") + ")");
        if (attempt < 2) new Handler(Looper.getMainLooper()).postDelayed(
            () -> serial.execute(() -> deliverStart(attempt + 1)), 250);
    }

    void detach() {
        account.media.foreground(false);
        serial.execute(() -> {
            account.cancel();
            synchronized (storage) {
                if (active == this) active = null;
                foregroundWrites.incrementAndGet();
            }
        });
    }

    void actionError(String op) { activity.deliver(signal(bytes("actionError"), bytes(op))); }

    void event(String name) { event(name, null); }

    void event(String name, String argument) {
        if (name.equals("pause")) account.media.foreground(false);
        else if (name.equals("resume")) account.media.foreground(true);
        serial.execute(() -> {
            if (active != this) return;
            if (!started && !name.equals("pause")) return;
            activity.deliver(signal(bytes(name), argument == null ? null : bytes(argument)));
            if (name.equals("pause")) account.stopPolling();
        });
    }

    static void redraw(Context context, Runnable done) { refresh(context, null, done); }

    static void refresh(Context context, String reason, Runnable done) {
        background.execute(() -> {
            try {
                // Publish the complete saved frame before touching the provider,
                // so a launcher update never replaces it with a reduced/blank card.
                if (reason != null) {
                    try {
                        Platform cached = active != null ? active : new Platform(context.getApplicationContext());
                        if (!cached.store.getString("state", "").isEmpty()) {
                            Widgets.update(cached.app, cached.message("widget"));
                        }
                    } catch (Throwable failure) {
                        Log.w("AnkiStreak", "Cached widget publication unavailable", failure);
                    }
                }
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
            case "api", "poll", "disconnect" -> account.request(op, new JSONObject(body), callback);
            case "credential" -> account.credential(activity, body, callback);
            case "media" -> account.media.request(data, callback);
            case "clear" -> account.clear();
            case "save" -> {
                synchronized (storage) {
                    // A headless refresh may have started before the Activity
                    // attached. Never let its stale model replace foreground
                    // preferences or edits made while it was running.
                    if (activity == null && (active != null || foregroundWrites.get() != writeEpoch)) {
                        return new byte[0];
                    }
                    if (!store.edit().putString("state", body).commit()) return null;
                    if (activity != null) foregroundWrites.incrementAndGet();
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
