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

/** Optional AnkiDroid foreground transition signal. No node access, screen
 * content, event text or package history is requested or stored. */
public final class ReviewEvents extends AccessibilityService {
    private final Handler timer = new Handler(Looper.getMainLooper());
    private boolean reviewing;
    private final Runnable leaving = () -> Platform.refresh(this, "reviewed", () -> {});
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { foreground(false); }
    };

    @Override public void onCreate() {
        super.onCreate();
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(screen, filter);
    }

    @Override protected void onServiceConnected() {
        super.onServiceConnected();
        reviewing = false;
        timer.removeCallbacks(leaving);
        Platform.refresh(this, "reconnect", () -> {});
    }

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event.getEventType() != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED || event.getPackageName() == null) return;
        String name = event.getPackageName().toString();
        if (name.isEmpty() || "com.android.systemui".equals(name)) return;
        if (reviewing && !Provider.ANKI.equals(name)) {
            for (InputMethodInfo ime : getSystemService(InputMethodManager.class).getEnabledInputMethodList()) {
                if (ime.getPackageName().equals(name)) return;
            }
        }
        foreground(Provider.ANKI.equals(name));
    }

    private void foreground(boolean next) {
        if (next == reviewing) return;
        reviewing = next;
        timer.removeCallbacks(leaving);
        if (next) Platform.refresh(this, "reviewed", () -> {});
        else timer.postDelayed(leaving, 500);
    }

    @Override public void onInterrupt() {}

    @Override public void onDestroy() {
        timer.removeCallbacks(leaving);
        unregisterReceiver(screen);
        super.onDestroy();
    }
}
