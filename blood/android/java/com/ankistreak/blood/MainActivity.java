package com.ankistreak.blood;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.Settings;
import android.util.SparseArray;
import android.view.View;

import androidx.core.content.FileProvider;

import org.bloodlang.ui.BloodView;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;

public final class MainActivity extends Activity {
    private Platform host;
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
        Updates updates = new Updates(getApplicationContext());
        updates.schedule();
        Updates.tasks.execute(() -> {
            try {
                updates.cleanCache();
            } catch (RuntimeException ignored) {}
        });
        surface = new BloodView(this, BloodView.Blending.SRGB);
        surface.setId(R.id.blood);
        primeSnapshot(restoredSnapshot(state), false);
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
        if (link.length() <= 2048) host.event("invite", link);
    }

    @Override protected void onResume() {
        super.onResume();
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
        surface.removeCallbacks(tick);
        surface.removeCallbacks(afterReview);
        host.event("pause");
        super.onPause();
    }

    @Override protected void onRestoreInstanceState(Bundle state) {
        super.onRestoreInstanceState(state);
        primeSnapshot(restoredSnapshot(state), true);
    }

    private byte[] restoredSnapshot(Bundle state) {
        if (state == null) return null;
        Bundle hierarchy = state.getBundle("android:viewHierarchyState");
        if (hierarchy == null) return null;
        SparseArray<Parcelable> views = hierarchy.getSparseParcelableArray("android:views");
        if (views == null) return null;
        Parcelable view = views.get(R.id.blood);
        return view instanceof Bundle saved ? saved.getByteArray("snapshot") : null;
    }

    /** Merge the current persisted start event into Blood's restore slot so
     * the first frame already contains the complete cached study data. */
    private void primeSnapshot(byte[] existing, boolean refresh) {
        byte[] event = host.primeEvent(refresh);
        if (event == null || event.length == 0) return;
        try {
            String raw = existing == null ? "" : new String(existing, StandardCharsets.UTF_8).trim();
            if (!raw.startsWith("{") || !raw.endsWith("}")) raw = "{\"session\":\"\",\"field\":0}";
            String quoted = JSONObject.quote(new String(event, StandardCharsets.UTF_8));
            String primed = setInitial(raw, quoted);
            Bundle viewState = new Bundle();
            viewState.putParcelable("view", new View.BaseSavedState((Parcelable) null));
            viewState.putByteArray("snapshot", primed.getBytes(StandardCharsets.UTF_8));
            SparseArray<Parcelable> container = new SparseArray<>();
            container.put(R.id.blood, viewState);
            surface.restoreHierarchyState(container);
        } catch (RuntimeException failure) {
            // The async start event still remains the authoritative fallback.
        }
    }

    /** Replace or append the initial start event without parsing numeric fields,
     * preserving raw u64 overlay ids above Java long range. */
    private static String setInitial(String raw, String quoted) {
        String key = "\"initial\":";
        int at = raw.indexOf(key);
        if (at >= 0) {
            int i = at + key.length();
            while (i < raw.length() && Character.isWhitespace(raw.charAt(i))) i++;
            if (i < raw.length() && raw.charAt(i) == '"') {
                int end = i + 1;
                boolean escaped = false;
                while (end < raw.length()) {
                    char c = raw.charAt(end++);
                    if (escaped) escaped = false;
                    else if (c == '\\') escaped = true;
                    else if (c == '"') break;
                }
                if (end <= raw.length()) return raw.substring(0, i) + quoted + raw.substring(end);
            }
        }
        String body = raw.substring(0, raw.length() - 1);
        String separator = body.trim().equals("{") || body.trim().endsWith(",") ? "" : ",";
        return body + separator + key + quoted + "}";
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        host.event("resume");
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
