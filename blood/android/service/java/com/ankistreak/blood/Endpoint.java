package com.ankistreak.blood;

import java.io.IOException;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

final class Endpoint {
    static HttpsURLConnection open(String path) throws IOException {
        return (HttpsURLConnection)new URL("https://192.145.45.73" + path).openConnection();
    }
}
