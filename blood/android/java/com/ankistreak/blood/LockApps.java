package com.ankistreak.blood;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Process;
import android.os.UserHandle;
import android.provider.Settings;
import android.telecom.TelecomManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.Collator;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;

/** Query launcher apps only on the picker worker. Recheck a single selected
 * package at use time, including role, component and installation changes. */
final class LockApps {
    private final Context app;
    private final PackageManager pm;
    private final Set<String> protectedApps = new HashSet<>();

    private static Intent main(String category) {
        return new Intent(Intent.ACTION_MAIN).addCategory(category);
    }

    private void protect(Intent intent, String only) {
        for (ResolveInfo match : pm.queryIntentActivities(intent.setPackage(only), 0)) {
            protectedApps.add(match.activityInfo.packageName);
        }
    }

    private LockApps(Context context, String only) {
        app = context;
        pm = app.getPackageManager();
        TelecomManager telecom = app.getSystemService(TelecomManager.class);
        if (telecom != null) protectedApps.add(telecom.getDefaultDialerPackage());
        for (String category : new String[]{Intent.CATEGORY_HOME, "android.intent.category.SECONDARY_HOME", Intent.CATEGORY_APP_MARKET,
                Intent.CATEGORY_APP_CONTACTS, Intent.CATEGORY_APP_EMAIL, Intent.CATEGORY_APP_MESSAGING}) {
            protect(main(category), only);
        }
        protect(new Intent(Settings.ACTION_SETTINGS), only);
        protect(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS), only);
        Uri ownPackage = Uri.parse("package:" + app.getPackageName());
        protect(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, ownPackage), only);
        protect(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, ownPackage), only);
        protect(new Intent(Intent.ACTION_DIAL), only);
        protect(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:")), only);
        protect(new Intent(Intent.ACTION_CALL_BUTTON), only);
        protect(new Intent("android.intent.action.INSTALL_PACKAGE", Uri.parse("content://example.invalid/app.apk")), only);
        protect(new Intent("android.intent.action.UNINSTALL_PACKAGE", ownPackage), only);
        protect(new Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse("content://example.invalid/app.apk"),
            "application/vnd.android.package-archive"), only);
        protect(new Intent(Intent.ACTION_DELETE, ownPackage), only);
        for (String scheme : new String[]{"tel", "sms", "smsto", "mms", "mmsto", "mailto", "imto", "sip"}) {
            protect(new Intent(Intent.ACTION_SENDTO, Uri.parse(scheme + ":")), only);
            protect(new Intent(Intent.ACTION_VIEW, Uri.parse(scheme + ":")), only);
        }
    }

    private boolean eligible(String id) throws PackageManager.NameNotFoundException {
        if (id.equals(app.getPackageName()) || id.startsWith("com.ankistreak.") || id.startsWith("com.ichi2.anki")
                || id.equals("android") || id.startsWith("com.android.") || protectedApps.contains(id)) return false;
        PackageInfo pkg = pm.getPackageInfo(id, PackageManager.GET_PERMISSIONS | PackageManager.GET_SERVICES);
        ApplicationInfo info = pkg.applicationInfo;
        if (info == null || !info.enabled || info.uid < Process.FIRST_APPLICATION_UID ||
                !Process.myUserHandle().equals(UserHandle.getUserHandleForUid(info.uid)) ||
                (info.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP |
                    ApplicationInfo.FLAG_PERSISTENT | ApplicationInfo.FLAG_SUSPENDED)) != 0) return false;
        // Never infer that an unclassified app is safe. Some installers do
        // not supply an entertainment category for well-known video feeds.
        if (info.category != ApplicationInfo.CATEGORY_GAME && info.category != ApplicationInfo.CATEGORY_NEWS
                && info.category != ApplicationInfo.CATEGORY_AUDIO && info.category != ApplicationInfo.CATEGORY_VIDEO
                && !id.equals("com.google.android.youtube") && !id.equals("com.instagram.android")
                && !id.equals("com.zhiliaoapp.musically") && !id.equals("com.netflix.mediaclient")
                && !id.equals("tv.twitch.android.app")) return false;
        if (pkg.requestedPermissions != null) for (String permission : pkg.requestedPermissions) {
            switch (permission) {
                case "android.permission.REQUEST_INSTALL_PACKAGES", "android.permission.REQUEST_DELETE_PACKAGES",
                    "android.permission.CALL_PHONE", "android.permission.ANSWER_PHONE_CALLS",
                    "android.permission.CALL_PRIVILEGED", "android.permission.READ_PHONE_NUMBERS",
                    "android.permission.MANAGE_OWN_CALLS", "android.permission.PROCESS_OUTGOING_CALLS",
                    "android.permission.SEND_SMS", "android.permission.READ_SMS", "android.permission.RECEIVE_SMS",
                    "android.permission.RECEIVE_MMS", "android.permission.READ_CALL_LOG" -> { return false; }
            }
        }
        if (pkg.services != null) for (ServiceInfo service : pkg.services) {
            if (service.permission == null) continue;
            switch (service.permission) {
                case "android.permission.BIND_ACCESSIBILITY_SERVICE", "android.permission.BIND_INPUT_METHOD",
                    "android.permission.BIND_INCALL_SERVICE", "android.permission.BIND_TELECOM_CONNECTION_SERVICE",
                    "android.permission.BIND_CALL_REDIRECTION_SERVICE", "android.permission.BIND_CALL_SCREENING_SERVICE",
                    "android.permission.BIND_RESPOND_VIA_MESSAGE" -> { return false; }
            }
        }
        return true;
    }

    private JSONObject appInfo(String id) throws PackageManager.NameNotFoundException, JSONException {
        if (!eligible(id)) return null;
        String label = pm.getApplicationLabel(pm.getApplicationInfo(id, 0)).toString()
            .replaceAll("[\\p{Cc}\\p{Cf}]", "").trim();
        if (label.isEmpty()) return null;
        if (label.codePointCount(0, label.length()) > 60) label = label.substring(0, label.offsetByCodePoints(0, 60)) + "…";
        return new JSONObject().put("id", id).put("label", label);
    }

    static String list(Context context) throws JSONException {
        LockApps apps = new LockApps(context, null);
        ArrayList<JSONObject> visible = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (ResolveInfo activity : apps.pm.queryIntentActivities(main(Intent.CATEGORY_LAUNCHER), 0)) {
            String id = activity.activityInfo.packageName;
            if (!activity.activityInfo.exported || !seen.add(id)) continue;
            try {
                JSONObject choice = apps.appInfo(id);
                if (choice != null) visible.add(choice);
            } catch (PackageManager.NameNotFoundException | SecurityException removed) {
                // A package can disappear while the user is in the picker.
            }
        }
        Collator order = Collator.getInstance();
        visible.sort((a, b) -> order.compare(a.optString("label"), b.optString("label")));
        return new JSONArray(visible).toString();
    }

    static JSONObject resolve(Context context, String id, String activity)
            throws PackageManager.NameNotFoundException, JSONException {
        PackageManager pm = context.getPackageManager();
        // Window state events also include panes, dialogs and keyboards.
        // Confirm an actual Activity of a launchable app without reading its UI.
        if (!pm.getActivityInfo(new ComponentName(id, activity), 0).enabled) return null;
        for (ResolveInfo launcher : pm.queryIntentActivities(main(Intent.CATEGORY_LAUNCHER).setPackage(id), 0)) {
            if (launcher.activityInfo.exported) return new LockApps(context, id).appInfo(id);
        }
        return null;
    }
}
