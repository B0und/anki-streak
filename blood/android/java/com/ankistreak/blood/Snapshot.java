package com.ankistreak.blood;

import android.content.Context;
import android.graphics.Bitmap;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

/** Package a complete Blood framebuffer for the launcher, without re-laying out its content. */
final class Snapshot {
    private final Context app;
    Bitmap bitmap;
    String description;

    Snapshot(Context app) { this.app = app; }

    native boolean paint(byte[] model, int width, int height, int density, int budget);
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

    static byte[] read(Context app, byte[] raw) throws IOException {
        if (raw.length == 0) return app.getNoBackupFilesDir().getAbsolutePath().getBytes(StandardCharsets.UTF_8);
        try (DataInputStream asset = new DataInputStream(app.getAssets().open(new String(raw, StandardCharsets.UTF_8)))) {
            byte[] data = new byte[asset.available()];
            asset.readFully(data);
            return data;
        }
    }

    byte[] asset(byte[] name) throws IOException { return read(app, name); }
}
