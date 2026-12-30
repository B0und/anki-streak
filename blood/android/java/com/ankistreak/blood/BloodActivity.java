package com.ankistreak.blood;

import android.app.Activity;
import android.os.Build;
import android.view.View;

import org.bloodlang.ui.BloodView;

/** Each window owns its Blood surface. A pause never takes ownership
 * of the main Activity's account, requests or study refresh worker. */
abstract class BloodActivity extends Activity {
    BloodView surface;

    final void showSurface() {
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        surface = new BloodView(this, BloodView.Blending.SRGB);
        surface.setId(R.id.blood);
        surface.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
            public void onViewAttachedToWindow(View view) { attached(); }
            public void onViewDetachedFromWindow(View view) { detached(); }
        });
        setContentView(surface);
    }

    abstract void attached();
    abstract void detached();
    final boolean deliver(byte[] data) { return surface.postEvent(0, data); }

    // Invoked by the BloodView render thread.
    abstract void post(byte[] request, boolean read);
    final byte[] asset(byte[] name) throws java.io.IOException { return Snapshot.read(this, name); }
    final void icons(boolean dark) { runOnUiThread(() -> surface.setDarkStatusBarIcons(dark)); }
}
