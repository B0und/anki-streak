package com.ankistreak.blood;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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
            options.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, card(app, viewport, model, request.getInt("budget")));
            return options;
        } catch (JSONException | RuntimeException unavailable) {
            Log.w("AnkiStreak", "Widget preview unavailable", unavailable);
            return null;
        }
    }

    static boolean pin(Context context, String size, Bundle options) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        return manager.isRequestPinAppWidgetSupported() &&
            manager.requestPinAppWidget(component(context, size), options, null);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        PendingResult result = goAsync();
        Platform.refresh(context, "widget", result::finish);
    }

    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        PendingResult result = goAsync();
        Platform.redraw(context, result::finish);
    }

    @Override public void onDeleted(Context context, int[] ids) {
        PendingResult result = goAsync();
        Platform.redraw(context, result::finish);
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

    private static RemoteViews card(Context context, SizeF size, byte[] model, int budget) {
        int width = Math.round(size.getWidth()), height = Math.round(size.getHeight());
        Snapshot frame = new Snapshot(context, width, height, budget);
        if (!frame.paint(model, width, height, false)) throw new IllegalStateException("Widget drawing failed");
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget);
        views.setImageViewBitmap(R.id.card, frame.bitmap);
        if (frame.description.length() > 0) views.setContentDescription(R.id.card, frame.description.toString());
        views.setOnClickPendingIntent(R.id.card, Platform.launch(context));
        return views;
    }

    static synchronized void update(Context context, byte[] model) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        JSONArray plans = sizes(context);
        for (int i = 0; i < plans.length(); i++) {
            try {
                JSONObject plan = plans.getJSONObject(i);
                JSONArray sizes = plan.getJSONArray("sizes");
                int budget = plan.getInt("budget");
                RemoteViews views;
                if (sizes.length() == 1) {
                    views = card(context, viewport(sizes, 0), model, budget);
                } else if (Build.VERSION.SDK_INT >= 31) {
                    Map<SizeF, RemoteViews> variants = new LinkedHashMap<>();
                    for (int j = 0; j < sizes.length(); j++) {
                        SizeF size = viewport(sizes, j);
                        variants.put(size, card(context, size, model, budget));
                    }
                    views = new RemoteViews(variants);
                } else {
                    views = new RemoteViews(card(context, viewport(sizes, 1), model, budget),
                        card(context, viewport(sizes, 0), model, budget));
                }
                manager.updateAppWidget(plan.getInt("id"), views);
            } catch (Exception failure) {
                Log.w("AnkiStreak", "Widget publication unavailable", failure);
            }
        }
    }
}
