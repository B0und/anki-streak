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

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Both launcher entries use the same scene. Only their initial size differs. */
public class Widgets extends AppWidgetProvider {
    public static final class Compact extends Widgets {}
    public static final class Tall extends Widgets {}

    private static ComponentName component(Context context, String size) {
        return new ComponentName(context, "tall".equals(size) ? Tall.class : Compact.class);
    }

    // Render on the same worker as widget updates. The launcher can show the
    // selected Blood frame before the user confirms the pin request.
    static Bundle preview(Context app, JSONObject request, byte[] model) {
        try {
            SizeF viewport = new SizeF(request.getInt("width"), request.getInt("height"));
            Bundle options = new Bundle();
            options.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, card(app, viewport, model, 800_000));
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

    private record Bounds(int id, List<SizeF> sizes, SizeF current) {}

    private static void add(List<SizeF> sizes, SizeF size) {
        if (size != null && size.getWidth() >= 1 && size.getWidth() <= 4096 &&
            size.getHeight() >= 1 && size.getHeight() <= 4096 && !sizes.contains(size)) sizes.add(size);
    }

    private static float distance(SizeF a, SizeF b) {
        return Math.abs(a.getWidth() - b.getWidth()) + Math.abs(a.getHeight() - b.getHeight());
    }

    private static List<Bounds> bounds(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        float density = context.getResources().getDisplayMetrics().density;
        boolean wide = context.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        List<Bounds> result = new ArrayList<>();
        for (Class<?> provider : new Class<?>[]{Compact.class, Tall.class}) {
            for (int id : manager.getAppWidgetIds(new ComponentName(context, provider))) {
                Bundle options = manager.getAppWidgetOptions(id);
                SizeF portrait = new SizeF(options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
                    options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT));
                SizeF landscape = new SizeF(options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH),
                    options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT));
                List<SizeF> sizes = new ArrayList<>();
                if (Build.VERSION.SDK_INT >= 31) {
                    List<SizeF> exact = BundleCompat.getParcelableArrayList(options,
                        AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF.class);
                    if (exact != null && exact.size() <= 16) for (SizeF size : exact) add(sizes, size);
                }
                if (sizes.isEmpty()) {
                    add(sizes, portrait);
                    add(sizes, landscape);
                }
                if (sizes.isEmpty()) {
                    AppWidgetProviderInfo info = manager.getAppWidgetInfo(id);
                    if (info != null) add(sizes, new SizeF(info.minWidth / density, info.minHeight / density));
                    if (sizes.isEmpty()) continue;
                }
                SizeF target = wide ? landscape : portrait;
                SizeF current = sizes.get(0);
                for (SizeF size : sizes) if (distance(size, target) < distance(current, target)) current = size;
                result.add(new Bounds(id, sizes, current));
            }
        }
        return result;
    }

    static JSONArray sizes(Context context) throws JSONException {
        JSONArray sizes = new JSONArray();
        try {
            for (Bounds b : bounds(context))
                sizes.put(new JSONObject().put("id", b.id)
                    .put("width", Math.round(b.current.getWidth())).put("height", Math.round(b.current.getHeight())));
        } catch (RuntimeException unavailable) {
            Log.w("AnkiStreak", "Widget dimensions unavailable", unavailable);
        }
        return sizes;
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

    static void update(Context context, byte[] model) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        DisplayMetrics display = context.getResources().getDisplayMetrics();
        // RemoteViews counts the sum of all supplied bitmap variants against
        // the per-widget limit. Leave room for rounding on smaller screens.
        int pixels = Math.min(1_600_000, display.widthPixels * display.heightPixels);
        for (Bounds b : bounds(context)) {
            try {
                int budget = pixels / b.sizes.size();
                RemoteViews views;
                if (b.sizes.size() == 1) {
                    views = card(context, b.current, model, budget);
                } else if (Build.VERSION.SDK_INT >= 31) {
                    Map<SizeF, RemoteViews> variants = new LinkedHashMap<>();
                    for (SizeF size : b.sizes) variants.put(size, card(context, size, model, budget));
                    views = new RemoteViews(variants);
                } else {
                    views = new RemoteViews(card(context, b.sizes.get(1), model, budget),
                        card(context, b.sizes.get(0), model, budget));
                }
                manager.updateAppWidget(b.id, views);
            } catch (Exception failure) {
                Log.w("AnkiStreak", "Widget publication unavailable", failure);
            }
        }
    }
}
