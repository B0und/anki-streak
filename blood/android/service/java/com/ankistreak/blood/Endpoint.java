package com.ankistreak.blood;

import java.io.IOException;
import java.net.URL;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;

final class Endpoint {
    static final String ORIGIN = "https://192.145.45.73";

    static HttpsURLConnection open(String path) throws IOException {
        return (HttpsURLConnection)new URL(ORIGIN + path).openConnection();
    }

    static void identify(Account.Login login, Consumer<String> exchange, Consumer<String> denied) {
        login.prompt(exchange, denied);
    }
}
