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
    private final SharedPreferences store;

    Platform(Context context) {
        app = context.getApplicationContext();
        activity = context instanceof MainActivity main ? main : null;
        account = new Account(app);
        store = app.getSharedPreferences("blood", Context.MODE_PRIVATE);
    }

    private native boolean background(byte[] start);

    static byte[] encode(JSONObject data) { return data.toString().getBytes(StandardCharsets.UTF_8); }

    private JSONObject clock() throws JSONException {
        long at = System.currentTimeMillis();
        TimeZone zone = TimeZone.getDefault();
        return new JSONObject().put("at", at).put("zone", zone.getID()).put("offset", zone.getOffset(at))
            .put("changes", store.getLong("zoneChanges", 0));
    }

    private JSONObject environment() throws JSONException {
        Configuration config = app.getResources().getConfiguration();
        return new JSONObject().put("clock", clock())
            .put("ru", "ru".equals(config.getLocales().get(0).getLanguage()))
            .put("dark", (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
    }

    byte[] widget() throws JSONException {
        return encode(environment().put("settings", store.getString("state", "")));
    }

    private byte[] message(String event) { return message(event, ""); }

    private byte[] message(String event, String trigger) {
        try {
            JSONObject data = environment().put("event", event).put("access", Provider.access(app));
            if (!trigger.isEmpty()) data.put("trigger", trigger);
            if (event.equals("start") || event.equals("resume")) data.put("widgets", Widgets.sizes(app));
            if (event.equals("start")) data.put("settings", store.getString("state", ""))
                .put("background", activity == null).put("social", activity != null).put("account", account.present());
            if (event.equals("start") && activity != null)
                data.put("images", true).put("origin", Endpoint.ORIGIN);
            return encode(data);
        } catch (JSONException invalid) { throw new IllegalStateException(invalid); }
    }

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

    void actionError(String op) {
        try {
            activity.deliver(encode(new JSONObject().put("event", "actionError").put("op", op).put("clock", clock())));
        } catch (JSONException invalid) { throw new IllegalStateException(invalid); }
    }

    void event(String name) {
        if (name.equals("pause")) account.media.foreground(false);
        else if (name.equals("resume")) account.media.foreground(true);
        serial.execute(() -> {
            if (active != this) return;
            activity.deliver(message(name));
            if (name.equals("pause")) account.stopPolling();
        });
    }

    static void refresh(Context context, String reason, Runnable done) {
        serial.execute(() -> {
            try {
                Platform host = new Platform(context.getApplicationContext());
                if (reason.equals(Intent.ACTION_TIMEZONE_CHANGED)) {
                    long next = host.store.getLong("zoneChanges", 0) + 1;
                    host.store.edit().putLong("zoneChanges", next).apply();
                }
                if (active != null && active.activity.deliver(active.message("refresh", reason))) {
                    Widgets.update(host.app, host.widget());
                    return;
                }
                host.background(host.message("start", reason));
                Widgets.update(host.app, host.widget());
            } catch (Exception failure) {
                Log.w("AnkiStreak", "Background refresh unavailable", failure);
            } finally { done.run(); }
        });
    }

    static void redraw(Context context, Runnable done) {
        serial.execute(() -> {
            try {
                Platform host = new Platform(context.getApplicationContext());
                Widgets.update(host.app, host.widget());
            } catch (Exception failure) {
                Log.w("AnkiStreak", "Widget update unavailable", failure);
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

    void post(byte[] data) {
        try {
            JSONObject request = new JSONObject(new String(data, StandardCharsets.UTF_8));
            String op = request.getString("op");
            if (op.equals("dropMedia")) {
                account.media.drop();
                return;
            }
            if (op.equals("api") || op.equals("credential") || op.equals("media")) {
                long id = request.getLong("id");
                String body = request.getString("body");
                Account.Reply callback = (status, dataOut, error) -> {
                    if (active == this) activity.deliver(reply(id, dataOut, error, status));
                };
                serial.execute(() -> {
                    if (active != this) return;
                    if (op.equals("api")) account.request(body, callback);
                    else if (op.equals("media")) account.media.request(body, callback);
                    else account.credential(activity, body, callback);
                });
                return;
            }
            ExecutorService worker = (op.equals("decks") || op.equals("cards")) ? reads : serial;
            worker.execute(() -> {
                if (active != this) return;
                byte[] result = perform(request);
                if (result != null && active == this) activity.deliver(result);
            });
        } catch (JSONException invalid) {
            Log.e("AnkiStreak", "Malformed platform operation");
        }
    }

    // Synchronous path for the headless Blood worker, already on serial.
    byte[] execute(byte[] data) throws JSONException {
        return perform(new JSONObject(new String(data, StandardCharsets.UTF_8)));
    }

    private byte[] perform(JSONObject request) {
        String op = request.optString("op");
        String body = request.optString("body");
        long id = request.optLong("id");
        String result = "", error = "";
        try {
            switch (op) {
                case "clear" -> {
                    account.clear();
                    return id == 0 ? null : reply(id, "", "", 200);
                }
                case "save" -> {
                    boolean stored;
                    try { stored = store.edit().putString("state", body).commit(); }
                    catch (RuntimeException failure) { stored = false; }
                    if (!stored) return id == 0 ? message("storageError") : reply(id, "", "storageError", 0);
                    if (activity != null) redraw(app, () -> {});
                    return id == 0 ? null : reply(id, "", "", 200);
                }
                case "schedule" -> RefreshJob.schedule(app, body.equals("on"));
                case "notify" -> result = notify(body) ? "posted" : "blocked";
                case "pin" -> {
                    if (activity != null) {
                        JSONObject pin = new JSONObject(body);
                        activity.open(op, pin.getString("size"), Widgets.preview(app, pin, widget()));
                    }
                }
                case "notifyPermission", "open", "share", "copy" -> {
                    if (activity != null) activity.open(op, body, null);
                }
                case "decks", "cards" -> {
                    String access = Provider.access(app);
                    if (!access.equals("ready")) error = access;
                    else result = op.equals("cards") ? Provider.cards(app, body) : Provider.decks(app);
                }
                default -> error = "unsupported";
            }
        } catch (SecurityException denied) { error = "permission"; }
        catch (IllegalArgumentException unsupported) { error = "unsupported"; }
        catch (Exception failure) {
            error = "unavailable";
        }
        return id == 0 ? null : reply(id, result, error, 0);
    }

    byte[] reply(long id, String body, String error, int status) {
        try {
            return encode(new JSONObject().put("event", "reply").put("clock", clock())
                .put("id", id).put("body", body).put("error", error).put("status", status));
        } catch (JSONException invalid) { throw new IllegalStateException(invalid); }
    }
}
