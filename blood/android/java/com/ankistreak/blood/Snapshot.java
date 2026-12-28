package com.ankistreak.blood;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Platform drawing calls for Blood's already laid-out widget frame. */
final class Snapshot {
    final Bitmap bitmap;
    final StringBuilder description = new StringBuilder();
    private final Context app;
    private final Canvas canvas;
    private final Paint brush = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

    Snapshot(Context app, float width, float height, int budget) {
        this.app = app;
        // Bound memory for large/resizable launchers. Preserve the logical dp viewport.
        float density = app.getResources().getDisplayMetrics().density;
        float scale = Math.min(density, (float)Math.sqrt(budget / (width * height)));
        bitmap = Bitmap.createBitmap(Math.max(1, Math.round(width * scale)),
            Math.max(1, Math.round(height * scale)), Bitmap.Config.ARGB_8888);
        canvas = new Canvas(bitmap);
        canvas.scale(scale, scale);
        canvas.save();
    }

    native boolean paint(byte[] model, float width, float height);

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

    void image(float x, float y, float w, float h, float alpha, byte[] name) throws IOException {
        try (DataInputStream in = new DataInputStream(app.getAssets().open(new String(name, StandardCharsets.UTF_8)))) {
            int width = Integer.reverseBytes(in.readInt());
            int height = Integer.reverseBytes(in.readInt());
            if (width <= 0 || height <= 0 || width > 4096 || height > 4096) throw new IOException("Image bounds");
            byte[] data = new byte[width * height * 4];
            in.readFully(data);
            int[] colors = new int[width * height];
            for (int i = 0, p = 0; i < colors.length; i++, p += 4) {
                colors[i] = Color.argb(data[p+3] & 255, data[p] & 255, data[p+1] & 255, data[p+2] & 255);
            }
            Bitmap image = Bitmap.createBitmap(colors, width, height, Bitmap.Config.ARGB_8888);
            brush.setAlpha(Math.round(alpha * 255));
            canvas.drawBitmap(image, null, new RectF(x, y, x + w, y + h), brush);
            image.recycle();
        }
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
