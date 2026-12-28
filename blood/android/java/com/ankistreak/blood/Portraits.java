package com.ankistreak.blood;

import android.content.Context;
import android.graphics.Bitmap;

import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;

/** The native surface, launcher's Canvas and sample previews all consume the
 * same little-endian dimensions followed by straight-alpha RGBA pixels. */
final class Portraits {
    record Image(int width, int height, byte[] bytes) {
        Bitmap bitmap() {
            ByteBuffer rgba = ByteBuffer.wrap(bytes);
            rgba.position(8);
            int[] colors = new int[width * height];
            for (int i = 0; i < colors.length; i++) colors[i] = Integer.rotateRight(rgba.getInt(), 8);
            return Bitmap.createBitmap(colors, width, height, Bitmap.Config.ARGB_8888);
        }
    }

    static byte[] texture(Context app, byte[] path, boolean full) {
        Image original = read(app, path);
        if (original == null) return null;
        int w = original.width, h = original.height;
        float scale = 256f / Math.max(w, h);
        if (full || scale >= 1f) return original.bytes;
        Bitmap image = original.bitmap();
        try {
            Bitmap thumb = Bitmap.createScaledBitmap(image, Math.max(1, Math.round(w * scale)),
                Math.max(1, Math.round(h * scale)), true);
            return encode(thumb).bytes;
        } finally { image.recycle(); }
    }

    static Path directory(Context app) {
        return app.getNoBackupFilesDir().toPath().resolve("characters");
    }

    private static InputStream open(Context app, String name) throws IOException {
        if (name.matches("[a-zA-Z0-9_-]+\\.rgba")) return app.getAssets().open(name);
        if (!name.matches("custom-[a-f0-9]{32}/(waiting|happy)\\.rgba")) throw new IOException();
        Path base = directory(app);
        Path file = base.resolve(name);
        if (!file.toRealPath().equals(base.toRealPath().resolve(name))) throw new IOException();
        return Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS);
    }

    static Image read(Context app, byte[] path) {
        String name = new String(path, StandardCharsets.UTF_8);
        try (DataInputStream in = new DataInputStream(open(app, name))) {
            int width = Integer.reverseBytes(in.readInt());
            int height = Integer.reverseBytes(in.readInt());
            int limit = name.startsWith("custom-") ? 384 : 512;
            if (width <= 0 || height <= 0 || width > limit || height > limit) return null;
            byte[] data = frame(width, height).array();
            in.readFully(data, 8, data.length - 8);
            return in.read() == -1 ? new Image(width, height, data) : null;
        } catch (IOException | RuntimeException unavailable) {
            // Keep the remaining scene visible if a local image was damaged.
            return null;
        }
    }

    private static ByteBuffer frame(int width, int height) {
        return ByteBuffer.allocate(8 + 4 * width * height).order(ByteOrder.LITTLE_ENDIAN)
            .putInt(width).putInt(height).order(ByteOrder.BIG_ENDIAN);
    }

    private static native byte[] decodePortrait(byte[] encoded);

    static Image decode(byte[] encoded) throws IOException {
        byte[] data = decodePortrait(encoded);
        if (data == null || data.length < 8) throw new IOException();
        ByteBuffer frame = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        return new Image(frame.getInt(), frame.getInt(), data);
    }

    private static Image encode(Bitmap bitmap) {
        try {
            int w = bitmap.getWidth(), h = bitmap.getHeight();
            // getPixels returns unpremultiplied sRGB ARGB. Rotate A to the last byte.
            int[] pixels = new int[w * h];
            bitmap.getPixels(pixels, 0, w, 0, 0, w, h);
            ByteBuffer rgba = frame(w, h);
            for (int pixel : pixels) rgba.putInt(Integer.rotateLeft(pixel, 8));
            return new Image(w, h, rgba.array());
        } finally { bitmap.recycle(); }
    }
}
