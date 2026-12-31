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
import java.nio.ByteOrder;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

/** Package a complete Blood framebuffer for the launcher, without re-laying out its content. */
final class Snapshot {
    private final Context app;
    Bitmap bitmap;
    String description;

    private Canvas canvas;
    private Paint brush;

    private native boolean printFrame(byte[] model, float width, float height);
    private native byte[] printWidget(byte[] model);

    static byte[] export(Context app, byte[] request, int width, int height, boolean widget) throws IOException {
        Snapshot frame = new Snapshot(app);
        if (widget) {
            byte[] png = frame.printWidget(request);
            if (png == null || png.length == 0 || png.length > 16 * 1024 * 1024) throw new IOException();
            return png;
        }
        if (width <= 0 || height <= 0 || width > 1024 || height > 1024 ||
            (long)width * height > 1_000_000) throw new IOException();
        frame.bitmap = Bitmap.createBitmap(width * 2, height * 2, Bitmap.Config.ARGB_8888);
        try {
            frame.canvas = new Canvas(frame.bitmap);
            frame.canvas.scale(2f, 2f);
            frame.canvas.save();
            frame.brush = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            if (!frame.printFrame(request, width, height)) throw new IOException();
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            if (!frame.bitmap.compress(Bitmap.CompressFormat.PNG, 100, png) ||
                png.size() == 0 || png.size() > 16 * 1024 * 1024) throw new IOException();
            return png.toByteArray();
        } finally { frame.bitmap.recycle(); }
    }


    Snapshot(Context app) { this.app = app; }

    native boolean paint(byte[] model, int id, int width, int height, int density, int budget);
    private native byte[] sample(byte[] request, int width, int height);

    static byte[] preview(Context app, byte[] request, int width, int height) throws IOException {
        byte[] png = new Snapshot(app).sample(request, width, height);
        if (png == null) throw new IOException("Widget sample unavailable");
        return png;
    }

    boolean pixels(int width, int height, byte[] data, byte[] label) {
        if (width <= 0 || height <= 0 || width > 4096 || height > 4096 ||
            width * height > 1_600_000 || data.length != width * height * 4) return false;
        // ByteBuffer reads big-endian RRGGBBAA. Android's color API takes
        // straight AARRGGBB and handles premultiplication when storing pixels.
        ByteBuffer rgba = ByteBuffer.wrap(data);
        int[] colors = new int[width * height];
        for (int i = 0; i < colors.length; i++) colors[i] = Integer.rotateRight(rgba.getInt(), 8);
        bitmap = Bitmap.createBitmap(colors, width, height, Bitmap.Config.ARGB_8888);
        bitmap.setDensity(Bitmap.DENSITY_NONE);
        description = new String(label, StandardCharsets.UTF_8);
        return true;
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
        brush.setColor(color);
        brush.setTextSize(size);
        brush.setTypeface(Typeface.create(Typeface.DEFAULT, weight, false));
        brush.setTextAlign(align == 1 ? Paint.Align.CENTER : align == 2 ? Paint.Align.RIGHT : Paint.Align.LEFT);
        float baseline = y + (h - brush.ascent() - brush.descent()) / 2;
        canvas.drawText(value, x + align * w / 2, baseline, brush);
    }
}
