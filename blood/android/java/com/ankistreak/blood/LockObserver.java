package com.ankistreak.blood;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

import static java.nio.charset.StandardCharsets.UTF_8;

/** One transient foreground match, never a log. The service cancels a
 * pending read on another window, screen-off, timeout or disconnect. */
final class LockObserver {
    private static final long MAX_AGE = 1500;
    // A provider can ignore cancellation. Retain at most the one newer
    // foreground check while the previous call unwinds.
    private static final ThreadPoolExecutor checks = new ThreadPoolExecutor(
        1, 1, 0, TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(1), new ThreadPoolExecutor.DiscardOldestPolicy());
    private static native byte[] query();
    private static native byte[] prompt(byte[] facts);

    static volatile boolean connected;
    record Offer(byte[] prompt, String plan, String last, long eventTime, long expiresAt) {}
    private static Offer pending;
    private static long dismissUntil;

    private final Context app;
    private final Handler timer;
    private final SharedPreferences study;
    private String selected = "";
    private CancellationSignal reading;

    LockObserver(Context context, Handler timer) {
        this.app = context.getApplicationContext();
        this.timer = timer;
        study = app.getSharedPreferences("blood", Context.MODE_PRIVATE);
    }

    private static boolean fresh(long eventTime) {
        long age = SystemClock.uptimeMillis() - eventTime;
        return age >= 0 && age <= MAX_AGE;
    }

    private static boolean unlocked(Context context) {
        return context.getSystemService(PowerManager.class).isInteractive()
            && !context.getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    static Offer take(Context context) {
        Offer offer = pending;
        pending = null;
        return offer != null && connected && fresh(offer.eventTime()) && offer.expiresAt() > System.currentTimeMillis() && unlocked(context)
            && offer.plan().equals(LockStore.plan(context)) && offer.last().equals(LockStore.last(context))
            ? offer : null;
    }

    // Some devices send intervening system or dialog events when finishing
    // an Activity. A delayed return event must never re-open the same pause.
    static void dismissed() {
        pending = null;
        dismissUntil = SystemClock.uptimeMillis() + MAX_AGE;
    }

    void connection(boolean available) {
        if (!available) reset();
        if (connected == available) return;
        connected = available;
        Platform.lockServiceChanged(available);
    }

    void reset() {
        selected = "";
        pending = null;
        cancelRead();
    }

    private void cancelRead() {
        if (reading != null) {
            reading.cancel();
            reading = null;
        }
    }

    void window(AccessibilityEvent event, String id) {
        // Keep the one-session bypass across our own pause and the return
        // to the chosen app. An ordinary switch ends that session.
        if (id.equals(selected) || (id.equals(app.getPackageName())
                && PauseActivity.class.getName().contentEquals(String.valueOf(event.getClassName())))) return;
        reset();
        String plan = LockStore.plan(app);
        if (!connected || !LockStore.selected(plan, id) || event.getClassName() == null
                || (Build.VERSION.SDK_INT >= 33 && event.getDisplayId() != Display.DEFAULT_DISPLAY)) return;
        long at = event.getEventTime();
        if (!fresh(at) || !unlocked(app)) return;
        selected = id;
        if (at <= dismissUntil) return;
        String activity = event.getClassName().toString();
        CancellationSignal signal = new CancellationSignal();
        reading = signal;
        // A timeout or free launch is a pass for this visit. A subsequent
        // screen in the same app must not become a fresh launch.
        timer.postAtTime(() -> { if (reading == signal) cancelRead(); }, at + MAX_AGE);
        checks.execute(() -> check(id, activity, at, plan, signal));
    }

    private void check(String id, String activity, long at, String plan, CancellationSignal signal) {
        try {
            if (signal.isCanceled() || !fresh(at) || !plan.equals(LockStore.plan(app))) return;
            JSONObject choice = LockApps.resolve(app, id, activity);
            if (choice == null || !Provider.access(app).equals("ready")) return;
            JSONObject started = Platform.time(study);
            String settings = study.getString("state", "");
            JSONObject local = LockStore.facts(app);
            if (!plan.equals(local.getString("plan")) || signal.isCanceled()) return;
            String counts = Provider.cards(app, new String(query(), UTF_8), signal);
            if (signal.isCanceled() || !fresh(at)) return;
            Configuration config = app.getResources().getConfiguration();
            JSONObject facts = new JSONObject().put("started", started).put("clock", Platform.time(study))
                .put("local", local).put("settings", settings).put("app", choice).put("eligible", true)
                .put("access", Provider.access(app)).put("counts", counts)
                .put("ru", "ru".equals(config.getLocales().get(0).getLanguage()))
                .put("dark", (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
            byte[] data = prompt(facts.toString().getBytes(UTF_8));
            if (data == null || data.length == 0) return;
            long expiresAt = new JSONObject(new String(data, UTF_8)).getLong("expiresAt");
            Offer offer = new Offer(data, plan, local.getString("last"), at, expiresAt);
            timer.post(() -> {
                if (reading != signal || signal.isCanceled() || !connected || at <= dismissUntil || !fresh(at) || !unlocked(app)
                        || !plan.equals(LockStore.plan(app)) || !settings.equals(study.getString("state", ""))) return;
                reading = null;
                pending = offer;
                timer.postAtTime(() -> { if (pending == offer) pending = null; }, at + MAX_AGE);
                try {
                    app.startActivity(new Intent(app, PauseActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (RuntimeException denied) { pending = null; }
            });
        } catch (PackageManager.NameNotFoundException | JSONException | RuntimeException unavailable) {
            // Missing app, invalid data, unavailable provider or cancelled query. Fail open.
        }
    }
}
