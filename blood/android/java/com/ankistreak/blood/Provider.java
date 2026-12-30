package com.ankistreak.blood;

import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.CancellationSignal;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Pass search expressions through verbatim. Counts, exclusions and historical
 * decisions are owned by the shared Blood model. */
final class Provider {
    static final String ANKI = "com.ichi2.anki";
    static final String PERMISSION = ANKI + ".permission.READ_WRITE_DATABASE";
    private static final String AUTHORITY = ANKI + ".flashcards";
    private static final Uri DECKS = Uri.parse("content://" + AUTHORITY + "/decks");
    private static final Uri CARDS = Uri.parse("content://" + AUTHORITY + "/cards");

    static String access(Context context) {
        if (context.getPackageManager().resolveContentProvider(AUTHORITY, 0) == null) return "missing";
        return context.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED ? "ready" : "permission";
    }

    static String decks(Context context) throws JSONException {
        JSONArray decks = new JSONArray();
        try (Cursor rows = context.getContentResolver().query(DECKS,
                new String[]{"deck_id", "deck_name"}, null, null, null)) {
            if (rows == null) throw new IllegalStateException();
            while (rows.moveToNext()) {
                decks.put(new JSONObject().put("id", rows.getString(0)).put("name", rows.getString(1)));
            }
        }
        return decks.toString();
    }

    static String cards(Context context, String request) throws JSONException {
        return cards(context, request, null);
    }

    static String cards(Context context, String request, CancellationSignal cancellation) throws JSONException {
        JSONArray queries = new JSONArray(request);
        JSONArray result = new JSONArray();
        for (int i = 0; i < queries.length(); i++) {
            JSONObject item = queries.getJSONObject(i);
            boolean decks = item.getBoolean("decks");
            String[] columns = decks ? new String[]{"deck_id", "original_deck_id"} : new String[]{"_id"};
            try (Cursor rows = context.getContentResolver().query(CARDS,
                    columns, item.getString("query"), null, null, cancellation)) {
                if (rows == null) throw new IllegalStateException();
                if (decks) {
                    JSONArray pairs = new JSONArray();
                    while (rows.moveToNext()) {
                        pairs.put(new JSONArray().put(rows.isNull(0) ? "" : rows.getString(0))
                            .put(rows.isNull(1) ? "" : rows.getString(1)));
                    }
                    result.put(pairs);
                } else result.put(rows.getCount());
            }
        }
        return result.toString();
    }
}
