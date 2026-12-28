package com.ankistreak.blood;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.function.Consumer;

/** This source set only talks to the repository's loopback fixture. A real
 * Google token from the prompt must never reach the test server. */
final class Endpoint {
    static final String ORIGIN = "http://127.0.0.1:8787";

    static HttpURLConnection open(String path) throws IOException {
        return (HttpURLConnection)new URL(ORIGIN + path).openConnection();
    }

    static void identify(Account.Login login, Consumer<String> exchange, Consumer<String> denied) {
        if ("images".equals(login.activity().getIntent().getStringExtra("bloodJourney"))) {
            exchange.accept("fixture");
        } else {
            login.prompt(ignored -> denied.accept("cancelled"), denied);
        }
    }
}
