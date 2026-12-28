package com.ankistreak.blood;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;

/** Only exercise the local challenge and real system prompt. Never send
 * credentials or account data from a disposable emulator to a test server. */
final class Endpoint {
    static HttpURLConnection open(String path) throws IOException {
        if (!path.equals("/v1/auth/challenge")) throw new IOException("Only the test challenge is available");
        return (HttpURLConnection)new URL("http://127.0.0.1:8787" + path).openConnection();
    }
}
