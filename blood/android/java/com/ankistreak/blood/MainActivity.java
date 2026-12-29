package com.ankistreak.blood;

import android.Manifest;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;

public final class MainActivity extends BloodActivity {
    private Platform host;
    private boolean inAnki;
    private final Runnable afterReview = () -> host.event("reviewed");
    private final Runnable tick = new Runnable() {
        public void run() {
            host.event("tick");
            surface.postDelayed(this, 15_000);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        host = new Platform(this);
        showSurface();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (surface.isAttachedToWindow()) deliverLink(intent);
        else setIntent(intent);
    }

    private void deliverLink(Intent intent) {
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) return;
        String link = intent.getDataString();
        intent.setData(null);
        if (link.length() <= 2048) host.event("invite", link);
    }

    @Override protected void onResume() {
        super.onResume();
        if (surface.isAttachedToWindow()) host.event("resume");
        if (inAnki) {
            inAnki = false;
            surface.postDelayed(afterReview, 500);
        }
        surface.postDelayed(tick, 15_000);
    }

    @Override protected void onPause() {
        surface.removeCallbacks(tick);
        surface.removeCallbacks(afterReview);
        host.event("pause");
        super.onPause();
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        host.event("resume");
    }

    @Override void attached() { host.attach(); deliverLink(getIntent()); }
    @Override void detached() { host.detach(); }
    @Override void post(byte[] request, boolean read) { host.post(request, read); }

    void open(String op, String body, Bundle options) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            try {
                switch (op) {
                    case "open" -> {
                        switch (body) {
                            case "permission" -> requestPermissions(new String[]{Provider.PERMISSION}, 1);
                            case "accessibility" -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
                            case "anki" -> {
                                Intent intent = getPackageManager().getLaunchIntentForPackage(Provider.ANKI);
                                if (intent != null) {
                                    startActivity(intent);
                                    inAnki = true;
                                } else host.actionError("open");
                            }
                            default -> host.actionError("open");
                        }
                    }
                    case "notifyPermission" -> {
                        if (Build.VERSION.SDK_INT >= 33)
                            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
                    }
                    case "pin" -> {
                        if (!Widgets.pin(this, body, options)) host.actionError("pin");
                    }
                    case "copy" -> getSystemService(ClipboardManager.class)
                        .setPrimaryClip(ClipData.newPlainText(getString(R.string.name), body));
                    case "share" -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND)
                        .setType("text/plain").putExtra(Intent.EXTRA_TEXT, body), null));
                }
            } catch (RuntimeException unavailable) {
                host.actionError(op);
            }
        });
    }
}
