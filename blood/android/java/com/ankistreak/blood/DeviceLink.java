package com.ankistreak.blood;

import java.io.Closeable;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.net.Socket;
import java.net.UnknownHostException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/** One reader and one writer may use the pinned socket. Closing the raw
 * socket first lets lifecycle cancellation interrupt either, even mid-TLS. */
final class DeviceLink implements Closeable {
    private static final int MAX_FRAME = 16 * 1024 * 1024;
    private static final int HANDSHAKE_MS = 10_000, FRAME_MS = 60_000, IDLE_MS = 900_000;
    private static final Pattern INVITATION = Pattern.compile(
        "ankistreak://pair/v1/([0-9]{1,3})[.]([0-9]{1,3})[.]([0-9]{1,3})[.]([0-9]{1,3})/([1-9][0-9]{3,4})/([0-9a-f]{64})");
    private static final ScheduledThreadPoolExecutor timer = new ScheduledThreadPoolExecutor(1, task -> {
        Thread thread = new Thread(task, "Device sync timeout");
        thread.setDaemon(true);
        return thread;
    });
    static { timer.setRemoveOnCancelPolicy(true); }

    private record Invitation(InetAddress address, int port, byte[] pin) {}
    private final Invitation invite;
    private final Socket socket = new Socket(Proxy.NO_PROXY);
    private final int handshakeMs, frameMs;
    private volatile SSLSocket tls;
    private DataInputStream input;
    private DataOutputStream output;

    DeviceLink(String url) { this(url, 0); }

    // Only the JVM interoperability test supplies a timeout. That path
    // accepts exactly 127.0.0.1 and never a LAN or internet address.
    DeviceLink(String url, int loopbackTimeoutMs) {
        boolean test = loopbackTimeoutMs > 0;
        invite = parse(url, test);
        if (invite == null) throw new IllegalArgumentException("Invalid device invitation");
        handshakeMs = test ? loopbackTimeoutMs : HANDSHAKE_MS;
        frameMs = test ? loopbackTimeoutMs : FRAME_MS;
    }

    static boolean valid(String url) { return parse(url, false) != null; }

    private static Invitation parse(String url, boolean loopback) {
        if (url == null || url.length() > 128) return null;
        var match = INVITATION.matcher(url);
        if (!match.matches()) return null;
        byte[] ip = new byte[4];
        for (int i = 0; i < ip.length; i++) {
            String part = match.group(i + 1);
            int octet = Integer.parseInt(part);
            if (octet > 255 || (part.length() > 1 && part.startsWith("0"))) return null;
            ip[i] = (byte)octet;
        }
        int port = Integer.parseInt(match.group(5));
        if (port < 1024 || port > 65535) return null;
        byte[] pin = new byte[32];
        String hex = match.group(6);
        for (int i = 0; i < pin.length; i++) pin[i] = (byte)Integer.parseInt(hex.substring(2 * i, 2 * i + 2), 16);
        try {
            InetAddress address = InetAddress.getByAddress(ip);
            if (loopback ? !"127.0.0.1".equals(address.getHostAddress()) : !address.isSiteLocalAddress()) return null;
            return new Invitation(address, port, pin);
        } catch (UnknownHostException invalidAddress) { return null; }
    }

    static boolean sameSubnet(InetAddress local, int prefix, InetAddress peer) {
        if (prefix < 1 || prefix > 30 || local.getAddress().length != 4 || peer.getAddress().length != 4 ||
            !local.isSiteLocalAddress() || !peer.isSiteLocalAddress() || local.equals(peer)) return false;
        int mask = -1 << (32 - prefix);
        int a = ByteBuffer.wrap(local.getAddress()).getInt();
        int b = ByteBuffer.wrap(peer.getAddress()).getInt();
        return ((a ^ b) & mask) == 0 && (b & ~mask) != 0 && (b | mask) != -1;
    }

    private InetAddress localAddress() throws IOException {
        if (invite.address.isLoopbackAddress()) return invite.address;
        var interfaces = NetworkInterface.getNetworkInterfaces();
        while (interfaces != null && interfaces.hasMoreElements()) {
            var network = interfaces.nextElement();
            if (!network.isUp() || network.isLoopback() || network.isPointToPoint()) continue;
            for (var entry : network.getInterfaceAddresses()) {
                if (sameSubnet(entry.getAddress(), entry.getNetworkPrefixLength(), invite.address)) return entry.getAddress();
            }
        }
        throw new IOException("No matching local network");
    }

    // The full leaf fingerprint was scanned from the user's own desktop.
    // No DNS, system CA, other invitation or HTTP endpoint can substitute.
    private static final class Pin implements X509TrustManager {
        private final byte[] expected;
        Pin(byte[] expected) { this.expected = expected; }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
            throw new CertificateException("Client certificates are unsupported");
        }
        @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
            if (chain == null || chain.length != 1) throw new CertificateException("Expected one certificate");
            try {
                byte[] actual = MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                if (!MessageDigest.isEqual(actual, expected)) throw new CertificateException("Invitation mismatch");
                chain[0].checkValidity();
                chain[0].verify(chain[0].getPublicKey());
            } catch (GeneralSecurityException invalid) { throw new CertificateException(invalid); }
        }
    }

    private SSLSocket secure() throws IOException, GeneralSecurityException {
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[] { new Pin(invite.pin) }, null);
        SSLSocket result = (SSLSocket)context.getSocketFactory().createSocket(
            socket, invite.address.getHostAddress(), invite.port, true);
        boolean modern = Arrays.asList(result.getSupportedProtocols()).contains("TLSv1.3");
        result.setEnabledProtocols(modern ? new String[] { "TLSv1.3", "TLSv1.2" } : new String[] { "TLSv1.2" });
        var allowed = Arrays.asList("TLS_AES_128_GCM_SHA256", "TLS_AES_256_GCM_SHA384", "TLS_CHACHA20_POLY1305_SHA256",
            "TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256", "TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384");
        var suites = new ArrayList<>(Arrays.asList(result.getSupportedCipherSuites()));
        suites.retainAll(allowed);
        result.setEnabledCipherSuites(suites.toArray(new String[0]));
        return result;
    }

    // An absolute deadline also bounds a peer that trickles data just
    // before each socket timeout, or stops reading during a large write.
    private ScheduledFuture<?> deadline(int milliseconds) {
        return timer.schedule(this::abort, milliseconds, TimeUnit.MILLISECONDS);
    }

    String connect() throws IOException {
        var timeout = deadline(handshakeMs);
        try {
            socket.bind(new InetSocketAddress(localAddress(), 0));
            socket.connect(new InetSocketAddress(invite.address, invite.port), handshakeMs);
            tls = secure();
            tls.startHandshake();
            input = new DataInputStream(tls.getInputStream());
            output = new DataOutputStream(tls.getOutputStream());
            if (input.readInt() != 6) throw new IOException("Invalid pairing response");
            byte[] code = new byte[6];
            input.readFully(code);
            for (byte digit : code) if (digit < '0' || digit > '9') throw new IOException("Invalid pairing code");
            return new String(code, StandardCharsets.US_ASCII);
        } catch (GeneralSecurityException | RuntimeException error) {
            close();
            throw new IOException("Cannot establish device link", error);
        } catch (IOException error) {
            close();
            throw error;
        } finally { timeout.cancel(false); }
    }

    void send(byte[] frame) throws IOException {
        if (output == null || frame == null || frame.length == 0 || frame.length > MAX_FRAME) throw new IOException("Invalid frame");
        var timeout = deadline(frameMs);
        try {
            output.writeInt(frame.length);
            output.write(frame);
            output.flush();
        } catch (IOException error) {
            close();
            throw error;
        } finally { timeout.cancel(false); }
    }

    byte[] receive() throws IOException {
        if (input == null) throw new IOException("Disconnected");
        var timeout = deadline(IDLE_MS);
        try {
            int high = input.readUnsignedByte();
            timeout.cancel(false);
            timeout = deadline(frameMs);
            int size = high << 24 | input.readUnsignedByte() << 16 | input.readUnsignedShort();
            if (size <= 0 || size > MAX_FRAME) throw new IOException("Invalid frame");
            byte[] frame = new byte[size];
            input.readFully(frame);
            return frame;
        } catch (IOException error) {
            close();
            throw error;
        } finally { timeout.cancel(false); }
    }

    private void abort() {
        try { socket.close(); } catch (IOException ignored) {}
    }

    @Override public void close() {
        abort();
        SSLSocket secure = tls;
        if (secure != null) {
            try { secure.close(); } catch (IOException ignored) {}
        }
    }
}
