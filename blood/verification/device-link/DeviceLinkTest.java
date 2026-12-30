package com.ankistreak.blood;

import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

public final class DeviceLinkTest {
    private static final int LIMIT = 16 * 1024 * 1024;
    private static final String PREFIX = "ankistreak://pair/v1/";
    private static final String PIN = "abcd1234".repeat(8);

    private static void addresses() throws IOException {
        String path = "/12345/" + PIN;
        for (String host : new String[] {"10.0.0.1", "172.16.0.3", "172.31.0.4", "192.168.10.11"})
            assert DeviceLink.valid(PREFIX + host + path);
        for (String host : new String[] {"localhost", "127.0.0.1", "0.0.0.0", "169.254.1.1", "172.15.0.1",
                "172.32.0.1", "10.0.0.256", "010.0.0.1", "192.168.1.1:99", "10.0.0.1@10.0.0.2", "::1"})
            assert !DeviceLink.valid(PREFIX + host + path);
        String start = PREFIX + "10.0.0.2/";
        for (String suffix : new String[] {"1023/" + PIN, "65536/" + PIN, "01234/" + PIN, "1234/abc",
                "1234/" + PIN + "/etc", "1234/" + PIN + "?x", "1234/" + PIN + "\n", "1234/" + PIN + PIN})
            assert !DeviceLink.valid(start + suffix);
        var local = InetAddress.getByName("10.0.0.2");
        assert DeviceLink.sameSubnet(local, 24, InetAddress.getByName("10.0.0.3"));
        for (String bad : new String[] {"10.0.0.0", "10.0.0.2", "10.0.0.255", "10.0.1.3", "127.0.0.1"})
            assert !DeviceLink.sameSubnet(local, 24, InetAddress.getByName(bad));
    }

    @FunctionalInterface
    private interface IO { void run() throws IOException; }

    private static IOException rejected(IO operation) {
        try { operation.run(); }
        catch (IOException expected) { return expected; }
        throw new AssertionError("Unexpected success");
    }

    private static void roundtrip(DeviceLink link, String url) throws IOException {
        try (var second = new DeviceLink(url, 1000)) { rejected(second::connect); }
        rejected(() -> link.send(new byte[0]));
        rejected(() -> link.send(new byte[LIMIT + 1]));
        for (int length : new int[] {1, 257, LIMIT}) {
            byte[] data = new byte[length];
            for (int i = 0; i < length; i++) data[i] = (byte)(i * 37 + 3);
            link.send(data);
            byte[] answer = link.receive();
            assert answer.length == length;
            for (int i = 0; i < length; i++) assert answer[i] == (byte)(data[i] ^ 0x80);
        }
        rejected(link::receive);
    }

    private static void exercise(DeviceLink link, String mode, String url, Process desktop) throws Exception {
        switch (mode) {
            case "qr", "tls12" -> roundtrip(link, url);
            case "cancel" -> {
                var started = new CountDownLatch(1);
                var reader = new FutureTask<>(() -> { started.countDown(); return rejected(link::receive); });
                new Thread(reader).start();
                assert started.await(2, TimeUnit.SECONDS);
                link.close();
                reader.get(2, TimeUnit.SECONDS);
            }
            case "write-stop" -> {
                var writer = new FutureTask<>(() -> rejected(() -> link.send(new byte[LIMIT])));
                new Thread(writer).start();
                assert "partial".equals(desktop.inputReader(StandardCharsets.US_ASCII).readLine());
                assert !writer.isDone();
                link.close();
                writer.get(2, TimeUnit.SECONDS);
                desktop.getOutputStream().write('X');
                desktop.getOutputStream().flush();
            }
            case "bad-input", "partial" -> {
                // Send an invalid length on the real encrypted stream. Do
                // not expose a bypass of send()'s bounds to Android callers.
                var field = DeviceLink.class.getDeclaredField("output");
                field.setAccessible(true);
                var out = (DataOutputStream)field.get(link);
                out.writeInt(mode.equals("partial") ? 100 : LIMIT + 1);
                if (mode.equals("partial")) out.writeByte(0);
                out.flush();
                if (!mode.equals("partial")) rejected(link::receive);
            }
            case "stall" -> {
                long before = System.nanoTime();
                rejected(link::receive);
                assert System.nanoTime() - before >= 500_000_000L;
            }
            default -> rejected(link::receive);
        }
    }

    private static void session(String mode) throws Exception {
        var desktop = new ProcessBuilder("./desktop", mode).redirectError(ProcessBuilder.Redirect.INHERIT).start();
        try (var lines = desktop.inputReader(StandardCharsets.US_ASCII)) {
            String url = lines.readLine();
            assert url.startsWith(PREFIX + "127.0.0.1/") && !DeviceLink.valid(url);
            if (mode.equals("qr")) {
                var scan = new ProcessBuilder("zbarimg", "--nodbus", "--quiet", "--raw", "pair.pgm").start();
                assert scan.waitFor(5, TimeUnit.SECONDS) && scan.exitValue() == 0;
                assert url.equals(scan.inputReader(StandardCharsets.US_ASCII).readLine());
            }
            if (mode.equals("bad-pin")) url = url.substring(0, url.length() - 1) + (url.endsWith("0") ? "1" : "0");
            try (var link = new DeviceLink(url, mode.equals("stall") ? 800 : 10_000)) {
                if (mode.equals("expired")) {
                    rejected(link::connect);
                } else if (mode.equals("bad-pin")) {
                    Throwable reason = rejected(link::connect);
                    while (reason != null && !(reason instanceof CertificateException)) reason = reason.getCause();
                    assert reason instanceof CertificateException;
                } else {
                    String code = link.connect();
                    assert code.matches("[0-9]{6}") && code.equals(lines.readLine());
                    exercise(link, mode, url, desktop);
                }
            }
            assert desktop.waitFor(5, TimeUnit.SECONDS) && desktop.exitValue() == 0 : mode;
        } finally { desktop.destroyForcibly(); }
    }

    public static void main(String[] args) throws Exception {
        if (!DeviceLinkTest.class.desiredAssertionStatus()) throw new AssertionError("Run with -ea");
        addresses();
        for (String mode : new String[] {"qr", "tls12", "bad-pin", "empty", "oversize", "truncated",
                "bad-input", "partial", "stall", "cancel", "write-stop", "expired"}) {
            session(mode);
            System.out.println("OK " + mode);
        }
        try (var silent = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
             var link = new DeviceLink(PREFIX + "127.0.0.1/" + silent.getLocalPort() + "/" + PIN, 300)) {
            long before = System.nanoTime();
            rejected(link::connect);
            assert System.nanoTime() - before >= 200_000_000L;
        }
        System.out.println("OK handshake timeout");
    }
}
