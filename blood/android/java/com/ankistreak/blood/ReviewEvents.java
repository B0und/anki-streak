package com.ankistreak.blood;

import android.accessibilityservice.AccessibilityService;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;

import static java.nio.charset.StandardCharsets.UTF_8;

/** Optional AnkiDroid foreground transition signal. No node access, screen
 * content, event text or package history is requested or stored. */
public class ReviewEvents extends AccessibilityService {
    static { System.loadLibrary("streak"); }

    private static native int connected();
    private static native int windowChanged(int previous, boolean anki);
    private static native int screenOff(int previous);
    private static native int delayMillis(int signal);
    private static native byte[] trigger(int signal);

    private int signal;
    private final Handler timer = new Handler(Looper.getMainLooper());
    private final Runnable refresh = () -> Platform.refresh(this, new String(trigger(signal), UTF_8), () -> {});
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { schedule(screenOff(signal)); }
    };

    @Override public void onCreate() {
        super.onCreate();
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(screen, filter);
    }

    @Override protected void onServiceConnected() {
        super.onServiceConnected();
        schedule(connected());
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || event.getPackageName() == null) return;
        String name = event.getPackageName().toString();
        if (name.isEmpty() || "com.android.systemui".equals(name)) return;
        boolean anki = Provider.ANKI.equals(name);
        int next = windowChanged(signal, anki);
        if (next != 0 && !anki) {
            for (InputMethodInfo ime : getSystemService(InputMethodManager.class).getEnabledInputMethodList()) {
                if (ime.getPackageName().equals(name)) return;
            }
        }
        schedule(next);
    }

    private void schedule(int next) {
        if (next == 0) return;
        timer.removeCallbacks(refresh);
        signal = next;
        int delay = delayMillis(next);
        if (delay == 0) refresh.run();
        else timer.postDelayed(refresh, delay);
    }

    @Override public void onInterrupt() {}

    @Override public void onDestroy() {
        timer.removeCallbacks(refresh);
        unregisterReceiver(screen);
        super.onDestroy();
    }
}
