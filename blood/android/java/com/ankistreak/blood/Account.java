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

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** Platform credential prompt, secure storage and fixed-origin transport.
 * Shared Blood owns the session state machine and all social operations. */
final class Account {
    private static final String EXCHANGE = "/v1/auth/google";
    private static final ExecutorService network = Executors.newFixedThreadPool(4);
    private static final Object lock = new Object();
    private static volatile long generation;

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
        if (previous != null) Network.cancel(previous);
    }

    void clear() throws IOException {
        cancel();
        synchronized (lock) {
            generation++;
            session.clear();
        }
    }

    // Login and logout can race the handoff from the job to the serial worker.
    // Only the payload and generation can cross that boundary, never the token.
    record Claim(long epoch, byte[] data) {
        boolean publish(Runnable post) {
            synchronized (lock) {
                if (epoch != generation) return false;
                post.run();
                return true;
            }
        }
    }

    Claim claim(android.net.Network transport, CancellationSignal stop, BooleanSupplier live) throws Exception {
        final String token;
        final long epoch;
        synchronized (lock) {
            token = session.read();
            epoch = generation;
        }
        if (token == null || !live.getAsBoolean()) return null;
        HttpURLConnection connection = (HttpURLConnection)transport.openConnection(
            new URL(Endpoint.ORIGIN + "/v1/nudges/claim"));
        Network.Response response;
        stop.setOnCancelListener(() -> Network.cancel(connection));
        try { response = Network.claim(connection, token, () -> epoch == generation && live.getAsBoolean()); }
        finally {
            stop.setOnCancelListener(null);
            connection.disconnect();
        }
        if (response.status() != 200 || !live.getAsBoolean()) return null;
        return epoch == generation ? new Claim(epoch, response.data()) : null;
    }

    // The serial worker binds each request to the credential in effect when
    // Blood sent it. A queued logout cannot accidentally revoke a later login.
    void request(String op, JSONObject call, Reply reply) throws Exception {
        boolean auth = call.getBoolean("auth");
        final String token;
        synchronized (lock) { token = auth ? session.read() : null; }
        if (auth && token == null) {
            reply.send(401, "", "");
            return;
        }
        String header = call.optString("sessionId");
        boolean waiting = op.equals("poll");
        if (waiting) media.bind(header);
        if (op.equals("disconnect")) media.drop();
        final long epoch;
        synchronized (this) {
            if (waiting || op.equals("disconnect")) stopPolling();
            epoch = pollEpoch;
        }
        network.execute(() -> {
            try {
                HttpURLConnection connection = Endpoint.open(call.getString("path"));
                try {
                    if (waiting) synchronized (this) {
                        if (epoch != pollEpoch) {
                            reply.send(0, "", "cancelled");
                            return;
                        }
                        poll = connection;
                    }
                    var result = Network.json(connection, call.getString("method"), call.optString("body"),
                        header, token, waiting);
                    reply.send(result.status(), result.text(), "");
                } finally {
                    synchronized (this) { if (poll == connection) poll = null; }
                    connection.disconnect();
                }
            } catch (Exception failure) { reply.send(0, "", "unavailable"); }
        });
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
                        HttpURLConnection connection = Endpoint.open(EXCHANGE);
                        Network.Response result;
                        try { result = Network.json(connection, "POST", payload, "", null, false); }
                        finally { connection.disconnect(); }
                        // A new Activity must observe any save that won the race with detach.
                        synchronized (lock) {
                            if (!prompt.compareAndSet(signal, null) || current != generation) return;
                            if (result.status() >= 200 && result.status() < 300) {
                                // Invalidate any claim started while the login prompt was open.
                                generation++;
                                try { session.save(new JSONObject(result.text()).getString("token")); }
                                catch (Exception failure) { reply.send(0, "", "unavailable"); return; }
                            }
                        }
                        reply.send(result.status(), "", "");
                    } catch (Exception failure) { denied.accept("unavailable"); }
                }), denied);
            } catch (Exception failure) { denied.accept("unavailable"); }
        });
    }
}
