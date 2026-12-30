package com.ankistreak.blood;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import static java.nio.charset.StandardCharsets.UTF_8;

/** Separate local store, excluded by both backup rules. Only the settings
 * flow can write a plan. The pause screen can spend a break or erase it. */
final class LockStore {
    private static native byte[] startBreak(byte[] claim, byte[] clock);

    private static SharedPreferences file(Context context) {
        return context.getSharedPreferences("anki-lock", Context.MODE_PRIVATE);
    }

    static String plan(Context context) {
        try { return file(context).getString("plan", ""); }
        catch (ClassCastException invalid) { return ""; }
    }

    static String last(Context context) {
        try { return file(context).getString("last", ""); }
        catch (ClassCastException invalid) { return "invalid"; }
    }

    static JSONObject facts(Context context) throws JSONException {
        return new JSONObject().put("plan", plan(context)).put("last", last(context))
            .put("service", LockObserver.connected);
    }

    static boolean selected(String raw, String id) {
        if (raw.isEmpty()) return false;
        try {
            JSONObject plan = new JSONObject(raw);
            if (plan.getInt("consent") != 1) return false;
            JSONArray apps = plan.getJSONArray("apps");
            for (int i = 0; i < apps.length(); i++) if (id.equals(apps.getString(i))) return true;
        } catch (JSONException invalid) { return false; }
        return false;
    }

    static synchronized String save(Context context, String request) throws JSONException {
        JSONObject edit = new JSONObject(request);
        String plan = edit.getString("plan");
        if (plan.isEmpty()) {
            disable(context);
        } else {
            // A delayed edit cannot undo an emergency opt-out.
            if (!edit.getString("expected").equals(plan(context))) return null;
            if (!file(context).edit().putString("plan", plan).commit()) {
                disable(context);
                return null;
            }
        }
        return facts(context).toString();
    }

    static synchronized void disable(Context context) {
        file(context).edit().clear().apply();
    }

    static synchronized void spend(Context context, LockObserver.Offer offer, String claim) {
        if (!offer.plan().equals(plan(context)) || !offer.last().equals(last(context))) return;
        try {
            JSONObject now = Platform.time(context.getSharedPreferences("blood", Context.MODE_PRIVATE));
            byte[] data = startBreak(claim.getBytes(UTF_8), now.toString().getBytes(UTF_8));
            if (data != null && data.length != 0) file(context).edit().putString("last", new String(data, UTF_8)).apply();
        } catch (JSONException invalid) { /* Always let the app open. */ }
    }
}
