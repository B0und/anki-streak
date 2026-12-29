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
import android.os.CancellationSignal;
import android.util.Log;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;

/** System I/O for the Blood request queue. Only the serial executor may change
 * persisted state, start a headless refresh, or publish a RemoteViews snapshot. */
final class Platform {
    static { System.loadLibrary("streak"); }

    private static final ExecutorService serial = Executors.newSingleThreadExecutor();
    private static final ExecutorService reads = Executors.newSingleThreadExecutor();
    // The provider worker checks ownership before and after each slow query.
    // Only the serial worker is allowed to change this reference.
    private static volatile Platform active;
    private volatile boolean paused;
    private final Context app;
    private final MainActivity activity;
    private final Account account;
    private final SharedPreferences store;

    Platform(Context context) {
        app = context.getApplicationContext();
        activity = context instanceof MainActivity main ? main : null;
        account = new Account(app);
        store = app.getSharedPreferences("blood", Context.MODE_PRIVATE);
    }

    private native void background(byte[] reason);
    private native byte[] signal(byte[] event, byte[] reason);
    private native byte[] dispatch(byte[] request);
    private native byte[] reply(long id, int status, byte[] body, byte[] error);
    private native boolean nudgeEnabled(byte[] settings, byte[] clock);
    private native byte[] nudgeMessage(byte[] settings, byte[] claim, boolean ru);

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
            .put("nudgeAllowed", activity != null && nudgeAllowed())
            .put("ru", "ru".equals(config.getLocales().get(0).getLanguage()))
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
            scheduleNudges();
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
        if (name.equals("pause") || name.equals("resume")) {
            paused = name.equals("pause");
            account.media.foreground(!paused);
        }
        serial.execute(() -> {
            if (active != this) return;
            if (name.equals("resume")) scheduleNudges();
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

    private byte[] settings() { return bytes(store.getString("state", "")); }

    private boolean nudgeAllowed() {
        if (Build.VERSION.SDK_INT >= 33 &&
            app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        try {
            NotificationManager manager = app.getSystemService(NotificationManager.class);
            if (!manager.areNotificationsEnabled()) return false;
            NotificationChannel channel = manager.getNotificationChannel(NudgeJob.CHANNEL);
            return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
        } catch (RuntimeException unavailable) { return false; }
    }

    private void scheduleNudges() {
        try {
            byte[] saved = settings();
            boolean on = account.present() && nudgeEnabled(saved, null) && nudgeAllowed();
            NudgeJob.schedule(app, on);
            // A successful review or a stale reading retires the posted
            // reminder without disabling the next day's background checks.
            if (on && (!Provider.access(app).equals("ready") || !nudgeEnabled(saved, clock())))
                app.getSystemService(NotificationManager.class).cancel(NudgeJob.ID);
        } catch (RuntimeException | JSONException unavailable) {
            Log.w("AnkiStreak", "Could not schedule friend reminders");
        }
    }

    // Neither the Activity thread nor the widget executor waits for the server.
    void claimNudge(android.net.Network network, CancellationSignal stop) throws Exception {
        BooleanSupplier live = () -> {
            Platform open = active;
            return !stop.isCanceled() && (open == null || open.paused);
        };
        if (!live.getAsBoolean() || !nudgeAllowed() || !Provider.access(app).equals("ready")
                || !nudgeEnabled(settings(), clock())) return;
        Account.Claim claim = account.claim(network, stop, live);
        if (claim == null || !live.getAsBoolean()) return;
        // Recheck the latest persisted consent, clock and reviews on the same
        // worker as save/clear. Keep the JobService alive until this finishes.
        serial.submit(() -> {
            if (!live.getAsBoolean()) return false;
            boolean ru = "ru".equals(app.getResources().getConfiguration().getLocales().get(0).getLanguage());
            byte[] message = nudgeMessage(settings(), claim.data(), ru);
            return message != null && notify(new String(message, StandardCharsets.UTF_8), claim, live);
        }).get();
    }

    private PendingIntent study() {
        Intent open = app.getPackageManager().getLaunchIntentForPackage(Provider.ANKI);
        if (open == null) return launch(app);
        return PendingIntent.getActivity(app, NudgeJob.ID, open, PendingIntent.FLAG_IMMUTABLE);
    }

    private boolean notify(String body, Account.Claim claim, BooleanSupplier live) throws JSONException {
        if (Build.VERSION.SDK_INT >= 33 &&
            app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        JSONObject note = new JSONObject(body);
        boolean nudge = note.optBoolean("nudge");
        if (claim != null && !nudge) return false;
        if (nudge && (!account.present() || !Provider.access(app).equals("ready")
                || !nudgeEnabled(settings(), clock()))) return false;
        String channel = nudge ? NudgeJob.CHANNEL : "study";
        NotificationManager manager = app.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return false;
        manager.createNotificationChannel(new NotificationChannel(channel, app.getString(nudge ? R.string.friend_nudges : R.string.name),
            NotificationManager.IMPORTANCE_DEFAULT));
        NotificationChannel current = manager.getNotificationChannel(channel);
        if (current == null || current.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        Notification.Builder builder = new Notification.Builder(app, channel)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(note.getString("title")).setContentText(note.getString("text"))
            .setContentIntent(nudge ? study() : launch(app)).setAutoCancel(true);
        if (nudge) builder.setVisibility(Notification.VISIBILITY_PRIVATE)
            .setCategory(Notification.CATEGORY_REMINDER).setTimeoutAfter(2 * 60 * 60 * 1000L);
        Notification notification = builder.build();
        if (nudge && !live.getAsBoolean()) return false;
        if (claim != null) return claim.publish(() -> manager.notify(NudgeJob.ID, notification));
        manager.notify(nudge ? NudgeJob.ID : 1, notification);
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
            case "clear" -> {
                account.clear();
                scheduleNudges();
            }
            case "save" -> {
                if (!store.edit().putString("state", body).commit()) return null;
                scheduleNudges();
                if (activity != null) redraw(app, () -> {});
            }
            case "schedule" -> RefreshJob.schedule(app, body.equals("on"));
            case "notify" -> { return bytes(notify(body, null, () -> active == this && !paused) ? "posted" : "blocked"); }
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
