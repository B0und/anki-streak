package com.ankistreak.blood;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

/** Plain JVM checks. No Android device, provider, clipboard or external app. */
public final class StudioFilesTest {
    private static void check(boolean valid) {
        if (!valid) throw new AssertionError();
    }

    private static void refused(InputStream stream, int cap) throws IOException {
        try {
            StudioFiles.read(stream, cap);
            throw new AssertionError("Unexpectedly accepted a broken stream");
        } catch (IllegalArgumentException expected) { /* Stopped before validation. */ }
    }

    public static void main(String[] args) throws IOException {
        int cap = 42 + 16 * 384 * 384;
        byte[] art = new byte[cap];
        for (int i = 0; i < cap; i++) art[i] = (byte)i;
        InputStream chunks = new ByteArrayInputStream(art) {
            @Override public int available() { return 0; }
            @Override public int read(byte[] b, int off, int len) {
                return super.read(b, off, Math.min(len, 127));
            }
        };
        check(Arrays.equals(StudioFiles.read(chunks, cap), art));
        ByteArrayInputStream longFile = new ByteArrayInputStream(new byte[cap + 500]);
        refused(longFile, cap);
        check(longFile.available() == 499);
        refused(new InputStream() {
            @Override public int read() { throw new AssertionError(); }
            @Override public int read(byte[] b, int off, int len) { return 0; }
        }, cap);
        long now = 100_000_000;
        check(StudioFiles.fresh(now, now));
        check(!StudioFiles.fresh(now + 1, now));
        check(StudioFiles.fresh(now - StudioFiles.LIFETIME + 1, now));
        check(!StudioFiles.fresh(now - StudioFiles.LIFETIME, now));
        Path scratch = Files.createTempDirectory("anki-streak-documents");
        File cache = scratch.resolve("studio").toFile();
        try {
            for (int i = 0; i < 10; i++) {
                byte[] sample = {(byte)i, (byte)(i * 3)};
                File output = StudioFiles.stage(cache, i % 2 == 0, sample);
                check(output.getName().endsWith(i % 2 == 0 ? ".ankistyle" : ".png"));
                check(Arrays.equals(Files.readAllBytes(output.toPath()), sample));
            }
            File[] files = cache.listFiles();
            check(files != null && files.length == StudioFiles.CAPACITY);
            check(files[0].setLastModified(1));
            StudioFiles.prune(cache, StudioFiles.CAPACITY);
            check(!files[0].exists() && cache.listFiles().length == StudioFiles.CAPACITY - 1);
        } finally {
            StudioFiles.prune(cache, 0);
            Files.deleteIfExists(cache.toPath());
            Files.delete(scratch);
        }
        System.out.println("Android stream cap, short reads, non-progress, expiry and staging limits passed");
    }
}
