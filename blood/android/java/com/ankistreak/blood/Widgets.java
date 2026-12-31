package com.ankistreak.blood;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.util.SizeF;
import android.util.Log;
import android.widget.RemoteViews;
import androidx.core.os.BundleCompat;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Both launcher entries use the same scene. Only their initial size differs. */
public class Widgets extends AppWidgetProvider {
    public static final class Compact extends Widgets {}
    public static final class Tall extends Widgets {}
    private static final Class<?> COMPACT = BuildConfig.DEBUG
        ? Compact.class : com.ankistreak.anime.AnkiStreakProvider.class;

    private static ComponentName component(Context context, String size) {
        return new ComponentName(context, "tall".equals(size) ? Tall.class : COMPACT);
    }

    // Render on the same worker as widget updates. The launcher can show the
    // selected Blood frame before the user confirms the pin request.
    static synchronized Bundle preview(Context app, JSONObject request, byte[] model) {
        try {
            SizeF viewport = new SizeF(request.getInt("width"), request.getInt("height"));
            Bundle options = new Bundle();
            options.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW,
                card(app, request.getInt("id"), viewport, model,
                    request.getInt("density"), request.getInt("budget")));
            return options;
        } catch (JSONException | RuntimeException unavailable) {
            Log.w("AnkiStreak", "Widget preview unavailable");
            return null;
        }
    }

    static boolean pin(Context context, String body, Bundle options) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (!manager.isRequestPinAppWidgetSupported()) return false;
        PendingIntent callback = null;
        boolean requested = false;
        try {
            JSONObject request = new JSONObject(body);
            String size = request.getString("size");
            String source = request.getString("source");
            ComponentName provider = component(context, size);
            if (!source.isEmpty()) {
                // Android fills in the new ID. Keep the receiver private and
                // each request distinct, even for two identical previews.
                Intent intent = new Intent(context, Pinned.class).setAction(UUID.randomUUID().toString())
                    .putExtra("size", size).putExtra("source", source)
                    .putExtra("existing", manager.getAppWidgetIds(provider));
                int mutable = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
                callback = PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_ONE_SHOT | mutable);
            }
            requested = manager.requestPinAppWidget(provider, options, callback);
            return requested;
        } catch (JSONException invalid) {
            return false;
        } finally {
            if (!requested && callback != null) callback.cancel();
        }
    }

    public static final class Pinned extends BroadcastReceiver {
        @Override public void onReceive(Context context, Intent intent) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            int[] existing = intent.getIntArrayExtra("existing");
            String source = intent.getStringExtra("source");
            if (id <= 0 || existing == null || source == null || source.isEmpty()) return;
            for (int previous : existing) if (previous == id) return;
            AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
            if (info == null || !component(context, intent.getStringExtra("size")).equals(info.provider)) return;
            PendingResult result = goAsync();
            Platform.widgetsChanged(context, "{\"pin\":" + id + ",\"source\":" + JSONObject.quote(source) + "}", null);
            Platform.redraw(context, result::finish);
        }
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        PendingResult result = goAsync();
        Platform.widgetsChanged(context, "", null);
        Platform.refresh(context, "widget", result::finish);
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        PendingResult result = goAsync();
        Platform.widgetsChanged(context, "", null);
        Platform.redraw(context, result::finish);
    }

    @Override public void onDeleted(Context context, int[] ids) {
        PendingResult result = goAsync();
        Platform.widgetsChanged(context, "{\"old\":" + Arrays.toString(ids) + ",\"new\":[]}", null);
        Platform.redraw(context, result::finish);
    }

    @Override public void onRestored(Context context, int[] oldIds, int[] newIds) {
        // AppWidgetProvider calls onUpdate next in this same broadcast.
        // Queue the remap first, sharing that update's pending result.
        Platform.widgetsChanged(context, "{\"old\":" + Arrays.toString(oldIds)
            + ",\"new\":" + Arrays.toString(newIds) + "}", newIds);
    }

    static void restored(Context context, int[] ids) {
        if (Build.VERSION.SDK_INT < 30) return;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        Bundle options = new Bundle();
        options.putBoolean(AppWidgetManager.OPTION_APPWIDGET_RESTORE_COMPLETED, true);
        for (int id : ids) manager.updateAppWidgetOptions(id, options);
    }

    private static native byte[] layout(byte[] options);

    private static JSONObject size(float width, float height) throws JSONException {
        return new JSONObject().put("width", width).put("height", height);
    }

    private static SizeF viewport(JSONArray sizes, int index) throws JSONException {
        JSONObject size = sizes.getJSONObject(index);
        return new SizeF((float)size.getDouble("width"), (float)size.getDouble("height"));
    }

    static JSONArray sizes(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        DisplayMetrics display = context.getResources().getDisplayMetrics();
        boolean wide = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        JSONArray result = new JSONArray();
        for (Class<?> provider : new Class<?>[]{COMPACT, Tall.class}) {
            for (int id : manager.getAppWidgetIds(new ComponentName(context, provider))) {
                try {
                    Bundle options = manager.getAppWidgetOptions(id);
                    JSONArray sizes = new JSONArray();
                    if (Build.VERSION.SDK_INT >= 31) {
                        List<SizeF> exact = BundleCompat.getParcelableArrayList(options,
                            AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF.class);
                        if (exact != null) for (SizeF s : exact) {
                            if (s != null) sizes.put(size(s.getWidth(), s.getHeight()));
                        }
                    }
                    AppWidgetProviderInfo info = manager.getAppWidgetInfo(id);
                    byte[] plan = layout(new JSONObject().put("id", id).put("landscape", wide)
                        .put("density", Math.round(display.density * 1000))
                        .put("pixels", (long)display.widthPixels * display.heightPixels).put("sizes", sizes)
                        .put("portrait", size(options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
                            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)))
                        .put("rotated", size(options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH),
                            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)))
                        .put("fallback", info == null ? size(0, 0) : size(info.minWidth / display.density, info.minHeight / display.density))
                        .toString().getBytes(StandardCharsets.UTF_8));
                    if (plan != null) result.put(new JSONObject(new String(plan, StandardCharsets.UTF_8)));
                } catch (JSONException | RuntimeException unavailable) {
                    Log.w("AnkiStreak", "Widget dimensions unavailable", unavailable);
                }
            }
        }
        return result;
    }

    private static RemoteViews card(Context context, int id, SizeF size, byte[] model, int density, int budget) {
        int width = Math.round(size.getWidth()), height = Math.round(size.getHeight());
        Snapshot frame = new Snapshot(context);
        if (!frame.paint(model, id, width, height, density, budget)) throw new IllegalStateException("Widget drawing failed");
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget);
        views.setImageViewBitmap(R.id.card, frame.bitmap);
        if (!frame.description.isEmpty()) views.setContentDescription(R.id.card, frame.description);
        views.setOnClickPendingIntent(R.id.card, Platform.launch(context));
        return views;
    }

    static synchronized void update(Context context, byte[] model) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        JSONArray plans = sizes(context);
        for (int i = 0; i < plans.length(); i++) {
            try {
                JSONObject plan = plans.getJSONObject(i);
                int id = plan.getInt("id");
                JSONArray sizes = plan.getJSONArray("sizes");
                int density = plan.getInt("density");
                int budget = plan.getInt("budget");
                RemoteViews views;
                if (sizes.length() == 1) {
                    views = card(context, id, viewport(sizes, 0), model, density, budget);
                } else if (Build.VERSION.SDK_INT >= 31) {
                    // The launcher matches the original fractional dp keys.
                    // Only the shared logical canvas is rounded to whole dp.
                    Map<SizeF, RemoteViews> variants = new LinkedHashMap<>();
                    for (int j = 0; j < sizes.length(); j++) {
                        SizeF size = viewport(sizes, j);
                        variants.put(size, card(context, id, size, model, density, budget));
                    }
                    views = new RemoteViews(variants);
                } else {
                    // The legacy constructor takes landscape, then portrait.
                    views = new RemoteViews(card(context, id, viewport(sizes, 1), model, density, budget),
                        card(context, id, viewport(sizes, 0), model, density, budget));
                }
                manager.updateAppWidget(id, views);
            } catch (Exception failure) {
                Log.w("AnkiStreak", "Widget publication unavailable");
            }
        }
    }
}
