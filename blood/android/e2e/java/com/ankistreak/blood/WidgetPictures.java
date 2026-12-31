package com.ankistreak.blood;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.util.Log;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import org.json.JSONObject;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Render the actual RemoteViews bitmaps, independent of launcher padding and wallpaper. */
public final class WidgetPictures extends Instrumentation {
    @Override public void onCreate(Bundle args) { start(); }

    @Override public void onStart() {
        try {
            System.loadLibrary("streak");
            Configuration config = new Configuration();
            config.densityDpi = 320;
            Context app = getTargetContext().createConfigurationContext(config);
            String saved = new String(Snapshot.read(app, "study.json".getBytes(UTF_8)), UTF_8);
            JSONObject prefs = new JSONObject().put("snapshot", saved);
            JSONObject clock = new JSONObject().put("zone", "UTC").put("at", new JSONObject(saved).getLong("expiresAt"));
            JSONObject state = new JSONObject().put("clock", clock).put("dark", false).put("ru", false);
            capture(app, "widget-saved", state.put("settings", prefs.toString()), 380, 165, "12", "Saved");

            prefs.put("character", "emilia").put("transparency", 35);
            state.put("ru", true).put("settings", prefs.toString());
            capture(app, "widget-saved-small-ru", state, 140, 70, "12", "23 дня подряд");
            prefs.put("compactLayout", "studyPulse");
            capture(app, "widget-pulse-small-ru", state.put("settings", prefs.toString()), 140, 70, "12", "Сохранено");

            clock.put("at", clock.getLong("at") - 1);
            prefs.put("tall", true).put("transparency", 0);
            capture(app, "widget-week-ru", state.put("settings", prefs.toString()), 264, 166, "12", "23");

            prefs.put("character", "2b").put("transparency", 20).put("snapshot", "{\"streak\":25}");
            state.put("ru", false).put("settings", prefs.toString());
            capture(app, "widget-streak-only", state, 362, 214, "25 day streak", "mon tue wed thu fri sat sun Saved");
            capture(app, "widget-pulse-permission", state.put("access", "permission"), 140, 70,
                "25-day streak", "Saved", "Allow access");
            state.remove("access");
            prefs.remove("snapshot");
            prefs.put("reviewTarget", 37);
            capture(app, "widget-before-first-read", state.put("settings", prefs.toString()), 362, 214,
                "37 card goal", "mon tue wed thu fri sat sun");
            finish(Activity.RESULT_OK, new Bundle());
        } catch (Exception failure) {
            Bundle result = new Bundle();
            result.putString("failure", Log.getStackTraceString(failure));
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    private static void capture(Context app, String name, JSONObject state, int w, int h, String... expected) throws IOException {
        Snapshot frame = new Snapshot(app, w, h, w * h * 4);
        File dir = new File(app.getCacheDir(), "pictures");
        dir.mkdirs();
        try (FileOutputStream png = new FileOutputStream(new File(dir, name + ".png"))) {
            if (!frame.paint(state.toString().getBytes(UTF_8), w, h, false)) throw new IOException(name);
            for (String text : expected) {
                if (frame.description.indexOf(text) < 0) throw new IOException(name + " failed with " + frame.description);
            }
            if (!frame.bitmap.compress(Bitmap.CompressFormat.PNG, 100, png)) throw new IOException(name);
        } finally { frame.bitmap.recycle(); }
    }
}
