package com.ankistreak.blood;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.DataInputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/** Platform drawing calls for Blood's already laid-out widget frame. */
final class Snapshot {
    final Bitmap bitmap;
    final StringBuilder description = new StringBuilder();
    private final Context app;
    private final Canvas canvas;
    private final Paint brush = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

    Snapshot(Context app, float width, float height, int budget) {
        // Bound memory for large/resizable launchers. Preserve the logical dp viewport.
        this(app, width, height, Math.min(app.getResources().getDisplayMetrics().density,
            (float)Math.sqrt(budget / (width * height))));
    }

    private Snapshot(Context app, float width, float height, float scale) {
        this.app = app;
        bitmap = Bitmap.createBitmap(Math.max(1, Math.round(width * scale)),
            Math.max(1, Math.round(height * scale)), Bitmap.Config.ARGB_8888);
        canvas = new Canvas(bitmap);
        canvas.scale(scale, scale);
        canvas.save();
    }

    native boolean paint(byte[] model, float width, float height, boolean sample);
    private native boolean printFrame(byte[] model, float width, float height);

    static byte[] preview(Context app, byte[] request, int width, int height) throws IOException {
        return png(app, request, width, height, true);
    }

    static byte[] export(Context app, byte[] request, int width, int height) throws IOException {
        if ((long)width * height > 1_000_000) throw new IOException();
        return png(app, request, width, height, false);
    }

    private static byte[] png(Context app, byte[] request, int width, int height, boolean sample) throws IOException {
        if (width <= 0 || height <= 0 || width > 1024 || height > 1024) throw new IOException();
        Snapshot frame = new Snapshot(app, width, height, 2f);
        try {
            boolean ok = sample ? frame.paint(request, width, height, true) : frame.printFrame(request, width, height);
            if (!ok) throw new IOException();
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            if (!frame.bitmap.compress(Bitmap.CompressFormat.PNG, 100, png) ||
                png.size() == 0 || png.size() > (sample ? 1 : 16) * 1024 * 1024) throw new IOException();
            return png.toByteArray();
        } finally { frame.bitmap.recycle(); }
    }

    void clip(float x, float y, float w, float h, float radius) {
        canvas.restore();
        canvas.save();
        if (x == 0 && y == 0 && w == 0 && h == 0) return;
        if (radius > 0) {
            Path mask = new Path();
            mask.addRoundRect(x, y, x + w, y + h, radius, radius, Path.Direction.CW);
            canvas.clipPath(mask);
        } else canvas.clipRect(x, y, x + w, y + h);
    }

    void rect(float x, float y, float w, float h, float radius, int color, float line, int ink) {
        brush.setColor(color);
        canvas.drawRoundRect(x, y, x + w, y + h, radius, radius, brush);
        if (line > 0 && Color.alpha(ink) > 0) {
            float inset = line / 2;
            brush.setStyle(Paint.Style.STROKE);
            brush.setStrokeWidth(line);
            brush.setColor(ink);
            canvas.drawRoundRect(x + inset, y + inset, x + w - inset, y + h - inset,
                radius - inset, radius - inset, brush);
            brush.setStyle(Paint.Style.FILL);
        }
    }

    static byte[] read(Context app, byte[] raw) throws IOException {
        if (raw.length == 0) return app.getNoBackupFilesDir().getAbsolutePath().getBytes(StandardCharsets.UTF_8);
        try (DataInputStream asset = new DataInputStream(app.getAssets().open(new String(raw, StandardCharsets.UTF_8)))) {
            byte[] data = new byte[asset.available()];
            asset.readFully(data);
            return data;
        }
    }

    byte[] asset(byte[] name) throws IOException { return read(app, name); }

    void image(float x, float y, float w, float h, float alpha, byte[] data) {
        ByteBuffer rgba = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        int width = rgba.getInt(), height = rgba.getInt();
        rgba.order(ByteOrder.BIG_ENDIAN);
        int[] colors = new int[width * height];
        for (int i = 0; i < colors.length; i++) colors[i] = Integer.rotateRight(rgba.getInt(), 8);
        Bitmap image = Bitmap.createBitmap(colors, width, height, Bitmap.Config.ARGB_8888);
        try {
            brush.setAlpha(Math.round(alpha * 255));
            canvas.drawBitmap(image, null, new RectF(x, y, x + w, y + h), brush);
        } finally { image.recycle(); }
    }

    void text(float x, float y, float w, float h, float size, int weight, int align, int color, byte[] data) {
        String value = new String(data, StandardCharsets.UTF_8);
        if (description.length() > 0) description.append(' ');
        description.append(value);
        brush.setColor(color);
        brush.setTextSize(size);
        brush.setTypeface(Typeface.create(Typeface.DEFAULT, weight, false));
        brush.setTextAlign(align == 1 ? Paint.Align.CENTER : align == 2 ? Paint.Align.RIGHT : Paint.Align.LEFT);
        float baseline = y + (h - brush.ascent() - brush.descent()) / 2;
        canvas.drawText(value, x + align * w / 2, baseline, brush);
    }
}
