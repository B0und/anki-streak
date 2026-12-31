package com.ankistreak.blood;

import java.io.IOException;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.concurrent.*;
import static java.nio.charset.StandardCharsets.UTF_8;

// JNI names match Studio.java. Android's system picker is exercised
// separately on the emulator. No fixture entry points ship in the APK.
final class Studio {
    static native int limit();
    static native boolean valid(byte[] file);
    static native byte[] exportDesign(byte[] root, byte[] style);
    static native long installDesign(byte[] root, byte[] file, byte[] digest, byte[] settings);
}

final class Journey {
    static native long newModel();
    static native byte[] review(long state, byte[] frame, byte[] root, byte[] art);
    static native boolean restart(long state, byte[] root, byte[] art);
    static native byte[] step(long state, byte[] command, byte[] value);
    private record Event(long id, String op, String body) {}
    private final BlockingQueue<Event> events = new ArrayBlockingQueue<>(8);
    private final long state = newModel();
    private final Path scratch;
    private final DeviceSync phone;
    private final Path desktop;
    private long epoch;
    private Journey(Path root) {
        scratch = root.resolve("android");
        desktop = root.resolve("linux");
        phone = new DeviceSync(() -> scratch.toString().getBytes(UTF_8), (id, op, body) -> events.offer(new Event(id, op, body)));
    }
    private String[] act(String op, String value) {
        return new String(step(state, op.getBytes(UTF_8), value.getBytes(UTF_8)), UTF_8).split("\n", 3);
    }
    private String[] expect(String op) throws Exception {
        Event e = events.poll(8, TimeUnit.SECONDS);
        assert e != null && e.id == epoch && e.op.equals(op) : "Wanted "+op+", received "+(e==null ? "timeout" : e.op);
        return act(e.op, e.body);
    }
    private void send(String[] reply, String kind) {
        assert reply[0].equals(kind) : "Wanted "+kind+", received "+reply[0];
        assert Long.parseLong(reply[1]) == epoch;
        assert !reply[2].contains("phone-only") && !reply[2].contains("desktop-only");
        phone.send(epoch, kind.equals("deviceFiles"), reply[2].getBytes(UTF_8));
    }
    private String waitFile(String name) throws Exception {
        var path = desktop.resolve(name);
        for (int i=0; i<2000 && !Files.exists(path); i++) Thread.sleep(5);
        return Files.readString(path);
    }
    private void verifyFiles(int expected) throws IOException {
        var target = scratch.resolve("characters");
        if (Files.notExists(target)) { assert expected == 0; return; }
        try (var themes = Files.list(target)) {
            var installed = themes.toList();
            assert installed.size() == expected;
            for (var theme : installed) {
                for (String mood : new String[]{"waiting.rgba","happy.rgba"}) {
                    Path file = theme.resolve(mood);
                    assert Files.mismatch(file, desktop.resolve(scratch.relativize(file))) == -1;
                }
            }
        }
    }

    private boolean emptyGallery() throws IOException {
        var dir = scratch.resolve("widget-assets");
        if (Files.notExists(dir)) return true;
        try (var files = Files.list(dir)) { return files.findAny().isEmpty(); }
    }

    private void verifyDocument(byte[] root) throws Exception {
        byte[] file = Files.readAllBytes(scratch.resolve("trial.ankistyle"));
        assert Studio.limit() == 16 * 1024 * 1024 && Studio.valid(file);
        assert !Studio.valid(Arrays.copyOf(file, file.length - 1));
        assert Arrays.equals(file, Studio.exportDesign(root, Files.readAllBytes(scratch.resolve("state.json"))));
        Path friend = Files.createDirectory(scratch.resolve("file-host"));
        byte[] destination = friend.toString().getBytes(UTF_8);
        byte[] digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(file)).getBytes(UTF_8);
        byte[] settings = Files.readAllBytes(scratch.resolve("recipient/settings.json"));
        assert Studio.installDesign(destination, file, new byte[0], settings) == 0;
        for (boolean confirm : new boolean[]{false, true}) {
            long receipt = Studio.installDesign(destination, file, digest, settings);
            assert receipt != 0;
            DeviceSync.finish(receipt, confirm);
            assert Files.notExists(friend.resolve("characters")) : "Unused character files in imported design";
            try (var entries = Files.list(friend.resolve("widget-assets"))) {
                assert entries.count() == (confirm ? 2 : 0);
            }
        }
        assert Arrays.equals(file, Studio.exportDesign(destination, settings));
        System.out.println("PASS: native file JNI validation, reviewed digest, rollback, retry and exact export.");
    }

    private void run(int themes) throws Exception {
        byte[] art = System.getenv("ANKI_STREAK_ART_DIR").getBytes(UTF_8);
        byte[] root = scratch.toString().getBytes(UTF_8);
        String invitation = waitFile("invite");
        String[] open = act("open", invitation);
        assert open[0].equals("deviceOpen") && open[2].equals(invitation);
        epoch = Long.parseLong(open[1]);
        phone.open(epoch, new DeviceLink(invitation, 10000));
        assert expect("check")[0].equals(waitFile("check"));
        send(act("confirm", ""), "deviceSend");
        assert expect("frame")[0].equals("ready");
        for (boolean commit : new boolean[]{false,true}) {
            assert expect("frame")[0].equals("review");
            verifyFiles(0);
            send(act("apply", ""), "deviceSend");
            String[] reply = expect("data");
            byte[] digest = new byte[0];
            if (themes == 2 || themes == 3) {
                assert reply[0].equals("inspect") : reply[0];
                digest = review(state, phone.peek(epoch), root, art);
                assert digest != null && digest.length == 64 : "Unrenderable offer";
                verifyFiles(0);
                assert emptyGallery();
                reply = act("apply", "");
            }
            String[] save = reply;
            assert save[0].equals("saveDevice");
            assert save[2].contains("phone-only") && !save[2].contains("desktop-only");
            if (themes == 2) {
                // Night sky covers every size with its own image. Keep the
                // palette, but neither synthetic custom theme can travel.
                assert save[1].contains("\"character\":\"roxy\"") && save[1].contains("\"custom\":[]");
                assert !save[2].contains("Orbit") && !save[1].contains("custom-");
            } else assert save[2].contains("Orbit");
            assert save[1].contains("\"transparency\":30") && !save[1].contains("desktop-agent");
            boolean saved = phone.commit(epoch, save[1].getBytes(UTF_8), digest, save[2].getBytes(UTF_8), () -> {
                if (!commit) return false;
                try { Files.writeString(scratch.resolve("state.json"),save[2]); return true; }
                catch (IOException failure) { throw new AssertionError(failure); }
            });
            assert saved == commit;
            verifyFiles(commit && themes != 2 ? (themes == 3 ? 1 : themes) : 0);
            if (themes == 3) {
                assert !save[1].contains("pins") && !save[2].contains("Orbit 1");
                assert save[2].contains("\"pins\":[{\"id\":22,");
            }
            send(act(saved ? "saved" : "failed", ""), "deviceSend");
            if (themes == 3 && saved) {
                assert restart(state, root, art) : "Changing one widget altered its neighbor or lost the preview";
                System.out.println("PASS: after restart, Widget 1 matches the original PNG and Widget 2 matches the new preview.");
            }
            if (themes == 2) {
                if (!saved) assert emptyGallery() : "Failed commit left private art";
                else {
                    try (var stream = Files.list(scratch.resolve("widget-assets"))) {
                        var files = stream.toList();
                        assert files.size() == 2;
                        for (var file : files) assert Files.mismatch(file, desktop.resolve(scratch.relativize(file))) == -1;
                    }
                    assert restart(state, root, art) : "Restart or file round-trip changed the preview";
                    verifyDocument(root);
                    System.out.println("PASS: default and exact overrides, RGBA and atlas, reviewed twice, restart and AnkiStyle pixel parity.");
                }
            }
        }
        for (String result : new String[]{"ready", "sent"}) {
            send(act("edit", ""), "deviceSend");
            send(expect("frame"), "deviceFiles");
            String response = expect("frame")[0];
            assert response.equals(result) : "Return transfer failed: "+response;
        }
        var stop = act("stop", "");
        assert stop[0].equals("deviceStop");
        phone.stop(epoch);
        assert !phone.current(epoch);
        String stored = waitFile("desktop-blood.json");
        assert stored.contains("desktop-only") && !stored.contains("phone-only") && stored.contains("\"transparency\":43");
        String media = themes == 3 ? "one Agent style on the second of two equal widgets, original retained" : themes == 2 ? "two byte-exact design assets, zero unused portrait files" : (themes * 2) + " byte-exact portrait files";
        System.out.println("PASS: matching check, failed commit rolled back, fresh review, " + media
            + ", competing Linux edit retained, approved Android retry saved, revoked.");
    }
    public static void main(String[] args) throws Exception {
        System.load(args[0]);
        try { new Journey(Path.of(args[1])).run(Integer.parseInt(args[2])); }
        catch(Throwable failure) { failure.printStackTrace(); System.exit(1); }
        System.exit(0);
    }
}
