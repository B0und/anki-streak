package com.ankistreak.blood;

import android.content.Context;
import android.os.CancellationSignal;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException;
import androidx.credentials.exceptions.GetCredentialUnsupportedException;
import androidx.credentials.exceptions.NoCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;

/** Platform credential prompt, secure storage and fixed-origin transport.
 * Shared Blood owns the session state machine and all social operations. */
final class Account {
    private static final String EXCHANGE = "/v1/auth/google";
    private static final String POLL = "/v1/agent/next";
    private static final ExecutorService network = Executors.newFixedThreadPool(4);
    private static final Object lock = new Object();
    private static long generation;

    interface Reply { void send(int status, String body, String error); }
    final Media media;
    private final Session session;
    private long pollEpoch;
    private HttpURLConnection poll;
    private final AtomicReference<CancellationSignal> prompt = new AtomicReference<>();

    Account(Context context) {
        session = new Session(context);
        media = new Media(context);
    }

    boolean present() {
        synchronized (lock) { return session.present(); }
    }

    void cancel() {
        media.drop();
        CancellationSignal signal = prompt.getAndSet(null);
        if (signal != null) signal.cancel();
        stopPolling();
    }

    synchronized void stopPolling() {
        pollEpoch++;
        HttpURLConnection previous = poll;
        poll = null;
        if (previous != null) network.execute(previous::disconnect);
    }

    void clear() throws IOException {
        cancel();
        synchronized (lock) {
            generation++;
            session.clear();
        }
    }

    // The serial worker binds each request to the credential in effect when
    // Blood sent it. A queued logout cannot accidentally revoke a later login.
    void request(String raw, Reply reply) {
        try {
            JSONObject request = new JSONObject(raw);
            String path = request.getString("path");
            String method = request.getString("method");
            String header = request.optString("sessionId");
            String body = request.optString("body");
            URI route = URI.create(path);
            if (!path.startsWith("/v1/") || !path.equals(route.getRawPath()) ||
                !path.equals(route.normalize().getRawPath()) || route.getPath().equals(EXCHANGE) ||
                route.getPath().startsWith("/v1/transfer/") ||
                !route.getPath().matches("/v1/[a-zA-Z0-9_./-]+") || route.getPath().contains("..") ||
                !header.matches("[a-zA-Z0-9_-]{0,128}") || !method.matches("GET|POST|PUT|DELETE") ||
                (method.equals("GET") && !body.isEmpty())) {
                reply.send(400, "", "");
                return;
            }
            boolean auth = request.getBoolean("auth");
            final String token;
            synchronized (lock) { token = auth ? session.read() : null; }
            if (auth && token == null) {
                reply.send(401, "", "");
                return;
            }
            boolean waiting = path.equals(POLL) && method.equals("GET");
            if (waiting) media.bind(header);
            if (path.equals("/v1/agent/session") && method.equals("DELETE")) media.drop();
            long epoch;
            synchronized (this) {
                if (waiting || (path.equals("/v1/agent/session") && method.equals("DELETE"))) stopPolling();
                epoch = waiting ? pollEpoch : -1;
            }
            network.execute(() -> {
                try { send(path, method, body, header, token, epoch, reply); }
                catch (Exception failure) { reply.send(0, "", "unavailable"); }
            });
        } catch (Exception failure) { reply.send(0, "", "unavailable"); }
    }

    record Login(MainActivity activity, GetCredentialRequest request, CancellationSignal signal) {
        void prompt(Consumer<String> granted, Consumer<String> denied) {
            CredentialManager.create(activity).getCredentialAsync(activity, request, signal, network,
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    public void onResult(GetCredentialResponse result) {
                        try {
                            granted.accept(GoogleIdTokenCredential.createFrom(result.getCredential().getData()).getIdToken());
                        } catch (Exception failure) { denied.accept("unavailable"); }
                    }

                    public void onError(GetCredentialException error) {
                        denied.accept(error instanceof GetCredentialCancellationException ? "cancelled" :
                            error instanceof GetCredentialProviderConfigurationException ||
                            error instanceof GetCredentialUnsupportedException ||
                            error instanceof NoCredentialException ? "noProvider" : "unavailable");
                    }
                });
        }
    }

    void credential(MainActivity activity, String raw, Reply reply) {
        cancel();
        CancellationSignal signal = new CancellationSignal();
        prompt.set(signal);
        long current;
        synchronized (lock) { current = ++generation; }
        Consumer<String> denied = error -> {
            if (prompt.compareAndSet(signal, null)) reply.send(0, "", error);
        };
        activity.runOnUiThread(() -> {
            if (signal.isCanceled() || activity.isFinishing() || activity.isDestroyed()) return;
            try {
                JSONObject challenge = new JSONObject(raw);
                String nonce = challenge.getString("nonce");
                GetSignInWithGoogleOption google = new GetSignInWithGoogleOption.Builder(challenge.getString("webClientId"))
                    .setNonce(nonce).build();
                GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(google).build();
                Endpoint.identify(new Login(activity, request, signal), id -> network.execute(() -> {
                    if (signal.isCanceled()) return;
                    try {
                        String payload = new JSONObject().put("nonce", nonce).put("token", id).toString();
                        send(EXCHANGE, "POST", payload, "", null, -1, (status, body, error) -> {
                            if (status < 200 || status >= 300) {
                                if (prompt.compareAndSet(signal, null)) reply.send(status, "", error);
                                return;
                            }
                            try {
                                // A new Activity must observe any save that won the race with detach.
                                synchronized (lock) {
                                    if (!prompt.compareAndSet(signal, null) || current != generation) return;
                                    session.save(new JSONObject(body).getString("token"));
                                }
                                reply.send(200, "", "");
                            } catch (Exception failure) { reply.send(0, "", "unavailable"); }
                        });
                    } catch (Exception failure) { denied.accept("unavailable"); }
                }), denied);
            } catch (Exception failure) { denied.accept("unavailable"); }
        });
    }

    private void send(String path, String method, String body, String header, String token, long epoch, Reply reply) throws IOException {
        byte[] data = body.getBytes(StandardCharsets.UTF_8);
        if (data.length > 32 * 1024) {
            reply.send(400, "", "");
            return;
        }
        boolean polling = epoch >= 0;
        HttpURLConnection connection = Endpoint.open(path);
        try {
            if (polling) {
                synchronized (this) {
                    if (epoch != pollEpoch) {
                        reply.send(0, "", "cancelled");
                        return;
                    }
                    poll = connection;
                }
            }
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(polling ? 45_000 : 12_000);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Accept", "application/json");
            if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (!header.isEmpty()) connection.setRequestProperty("x-agent-session", header);
            if (data.length > 0) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = connection.getOutputStream()) { out.write(data); }
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            String result = "";
            if (stream != null) {
                try (InputStream input = stream; ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
                    byte[] chunk = new byte[8192];
                    int count;
                    while ((count = input.read(chunk)) >= 0) {
                        if (buffer.size() + count > 4 * 1024 * 1024) throw new IOException("Response too large");
                        buffer.write(chunk, 0, count);
                    }
                    result = buffer.toString(StandardCharsets.UTF_8.name());
                }
            }
            reply.send(status, result, "");
        } finally {
            synchronized (this) { if (poll == connection) poll = null; }
            connection.disconnect();
        }
    }
}
