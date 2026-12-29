package com.ankistreak.blood;

import android.content.Intent;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

import static java.nio.charset.StandardCharsets.UTF_8;

/** A normal, private, no-history Activity. Back and Home always work.
 * There is no overlay, global action or attempt to reopen a dismissed pause. */
public final class PauseActivity extends BloodActivity {
    private LockObserver.Offer offer;
    private final Runnable expire = this::finish;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        offer = LockObserver.take(this);
        if (offer == null || isInMultiWindowMode()) { finish(); return; }
        showSurface();
        surface.setSaveEnabled(false);
        surface.postDelayed(expire, Math.min(60_000, offer.expiresAt() - System.currentTimeMillis()));
    }

    @Override void attached() { if (!deliver(offer.prompt())) finish(); }
    @Override void detached() { surface.removeCallbacks(expire); }

    @Override protected void onPause() {
        LockObserver.dismissed();
        super.onPause();
        finish();
    }

    @Override void post(byte[] request, boolean read) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            try {
                JSONObject action = new JSONObject(new String(request, UTF_8));
                switch (action.getString("op")) {
                    case "disable" -> LockStore.disable(this);
                    case "useBreak" -> LockStore.spend(this, offer, action.getString("body"));
                    case "study" -> {
                        Intent anki = getPackageManager().getLaunchIntentForPackage(Provider.ANKI);
                        if (anki != null) startActivity(anki);
                    }
                }
            } catch (JSONException | RuntimeException unavailable) {
                // Even if AnkiDroid disappeared, return to the user's app.
            } finally { finish(); }
        });
    }
}
