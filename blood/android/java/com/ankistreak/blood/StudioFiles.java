package com.ankistreak.blood;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Comparator;
import java.util.concurrent.TimeUnit;

/** Storage bounds at the document and clipboard boundaries. */
final class StudioFiles {
    static final long LIFETIME = TimeUnit.HOURS.toMillis(1);
    static final int CAPACITY = 6;

    // Providers can omit or misreport the size. Inspect at most one byte
    // beyond the envelope and never accept a truncated prefix as the file.
    static byte[] read(InputStream stream, int limit) throws IOException {
        byte[] chunk = new byte[8192];
        ByteArrayOutputStream result = new ByteArrayOutputStream();
        while (true) {
            int remaining = limit - result.size();
            int count = stream.read(chunk, 0, Math.min(chunk.length, remaining + 1));
            if (count < 0) return result.toByteArray();
            if (count == 0 || count > remaining) throw new IllegalArgumentException();
            result.write(chunk, 0, count);
        }
    }

    static boolean fresh(long modified, long now) {
        return modified > now - LIFETIME && modified <= now;
    }

    static void prune(File directory, int keep) throws IOException {
        File[] files = directory.listFiles();
        if (files == null) return;
        Arrays.sort(files, Comparator.comparingLong(File::lastModified).reversed());
        long now = System.currentTimeMillis();
        for (File file : files) {
            if (fresh(file.lastModified(), now) && keep-- > 0) continue;
            Files.deleteIfExists(file.toPath());
        }
    }

    static File stage(File directory, boolean design, byte[] bytes) throws IOException {
        if (!directory.isDirectory() && !directory.mkdir()) throw new IOException();
        prune(directory, CAPACITY - 1);
        File item = File.createTempFile("Anki-Streak-", design ? ".ankistyle" : ".png", directory);
        try {
            Files.write(item.toPath(), bytes);
            return item;
        } catch (IOException failure) {
            Files.deleteIfExists(item.toPath());
            throw failure;
        }
    }
}
