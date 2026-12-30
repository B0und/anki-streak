package com.ankistreak.blood;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;

import androidx.core.content.FileProvider;

import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;
import org.bloodlang.ui.BloodView;

import java.io.File;
import java.util.function.Consumer;

public final class MainActivity extends Activity {
    private Platform host;
    Studio studio;
    private BloodView surface;
    private boolean inAnki;
    private boolean awaitingInstallPermission;
    private final Runnable afterReview = () -> host.event("reviewed");
    private final Runnable tick = new Runnable() {
        public void run() {
            host.event("tick");
            surface.postDelayed(this, 15_000);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN |
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        host = new Platform(this);
        studio = new Studio(this);
        Updates updates = new Updates(getApplicationContext());
        updates.schedule();
        Updates.tasks.execute(() -> {
            try {
                updates.cleanCache();
            } catch (RuntimeException ignored) {}
        });
        surface = new BloodView(this, BloodView.Blending.SRGB);
        surface.setId(R.id.blood);
        surface.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
            public void onViewAttachedToWindow(View view) { host.attach(); deliverLink(getIntent()); }
            public void onViewDetachedFromWindow(View view) { host.detach(); }
        });
        setContentView(surface);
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
        if (link.startsWith("ankistreak://pair/")) deviceLink(link);
        else if (link.length() <= 2048) host.event("invite", link);
    }

    byte[] incoming(long id, boolean file) {
        return file ? studio.peek(id) : host.peekDevice(id);
    }

    private void deviceLink(String link) {
        if (!isFinishing() && !isDestroyed()) host.event("deviceLink", DeviceLink.valid(link) ? link : "");
    }

    private void scanDevice() {
        var options = new GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build();
        GmsBarcodeScanning.getClient(this, options).startScan()
            .addOnSuccessListener(barcode -> deviceLink(barcode.getRawValue()))
            .addOnFailureListener(error -> host.event("deviceLink", "scanner"));
    }

    private void pasteDevice() {
        ClipData clip = getSystemService(ClipboardManager.class).getPrimaryClip();
        CharSequence value = clip != null && clip.getItemCount() == 1 ? clip.getItemAt(0).getText() : null;
        deviceLink(value != null && value.length() <= 128 ? value.toString() : "");
    }

    @Override protected void onResume() {
        super.onResume();
        studio.resumed = true;
        if (surface.isAttachedToWindow()) host.event("resume");
        if (awaitingInstallPermission) {
            awaitingInstallPermission = false;
            host.event("installAllowed", getPackageManager().canRequestPackageInstalls() ? "true" : "false");
        }
        if (inAnki) {
            inAnki = false;
            surface.postDelayed(afterReview, 500);
        }
        surface.postDelayed(tick, 15_000);
    }

    @Override protected void onPause() {
        studio.resumed = false;
        surface.removeCallbacks(tick);
        surface.removeCallbacks(afterReview);
        host.event("pause");
        super.onPause();
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (!studio.result(requestCode, resultCode, data)) super.onActivityResult(requestCode, resultCode, data);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        host.event("resume");
        if (code == 3 && results.length == 1 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED)
            host.event("deviceGranted");
    }

    boolean deliver(byte[] data) { return surface.postEvent(0, data); }

    // Invoked by the BloodView render thread.
    void post(byte[] request, boolean read) { host.post(request, read); }
    byte[] asset(byte[] name) throws java.io.IOException { return Snapshot.read(this, name); }
    void icons(boolean dark) { runOnUiThread(() -> surface.setDarkStatusBarIcons(dark)); }

    void requestInstallPermission() {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            try {
                awaitingInstallPermission = true;
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())));
            } catch (RuntimeException failure) {
                awaitingInstallPermission = false;
            }
        });
    }

    void launchInstaller(File apk, Consumer<Boolean> done) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) {
                done.accept(false);
                return;
            }
            boolean ok = false;
            try {
                Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".apk-update", apk);
                startActivity(new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                ok = true;
            } catch (RuntimeException failure) {
                ok = false;
            }
            done.accept(ok);
        });
    }

    void open(String op, String body, Bundle options) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            try {
                switch (op) {
                    case "devicePermission" -> {
                        if (Build.VERSION.SDK_INT >= 37) requestPermissions(new String[]{Manifest.permission.ACCESS_LOCAL_NETWORK}, 3);
                    }
                    case "scanDevice" -> scanDevice();
                    case "pasteDevice" -> pasteDevice();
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
                if (op.equals("scanDevice")) host.event("deviceLink", "scanner");
                else host.actionError(op);
            }
        });
    }
}
