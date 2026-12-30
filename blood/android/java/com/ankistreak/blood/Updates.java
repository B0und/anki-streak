package com.ankistreak.blood;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/** Signed GitHub APK updates. Network work runs off the serial request queue. */
final class Updates {
    static final ExecutorService tasks = Executors.newFixedThreadPool(2);
    private static final String CERTIFICATE = "15ccfdb1ab164994b925cbe9667218be7073815cf7892af5c43300fed06e9a13";
    private static final long MAX_APK_BYTES = 128L * 1024 * 1024;
    private static final Pattern TAG = Pattern.compile("v(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]?)\\.(0|[1-9][0-9]?)");
    private static final Pattern SHA = Pattern.compile("[0-9a-f]{64}");
    private static final int JOB_ID = 717044;
    private static final int SIGNING_FLAGS = PackageManager.GET_SIGNING_CERTIFICATES;

    private final Context context;

    Updates(Context context) {
        this.context = context.getApplicationContext();
    }

    private SharedPreferences preferences() {
        return context.getSharedPreferences("app-updates", Context.MODE_PRIVATE);
    }

    boolean automatic() {
        return preferences().getBoolean("unmetered", true);
    }

    boolean allowDownload() {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        return automatic() && manager != null && !manager.isActiveNetworkMetered();
    }

    void setAutomatic(boolean enabled) {
        preferences().edit().putBoolean("unmetered", enabled).apply();
        schedule();
    }

    void schedule() {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler == null) return;
        ComponentName component = new ComponentName(context, UpdateJob.class);
        if (!automatic()) {
            scheduler.cancel(JOB_ID);
            return;
        }
        JobInfo pending = scheduler.getPendingJob(JOB_ID);
        if (pending != null && component.equals(pending.getService())) return;
        try {
            scheduler.schedule(new JobInfo.Builder(JOB_ID, component)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                .setPeriodic(TimeUnit.HOURS.toMillis(6))
                .setPersisted(true).build());
        } catch (RuntimeException ignored) {
            Log.w("AnkiStreak", "Update check could not be scheduled", ignored);
        }
    }

    void cleanCache() {
        synchronized (Updates.class) {
            String installed = installedVersion();
            prune(updateDir(), null, installed);
        }
    }

    void prepareInstalledChannel() throws Exception {
        if (!allowDownload()) return;
        JSONObject release = checkRelease();
        if (release == null || !allowDownload()) return;
        prepare(release.getString("version"), release.getString("digest"), release.getLong("size"),
            true, sample -> {});
    }

    private File updateDir() {
        return new File(context.getCacheDir(), "app-update");
    }

    private String installedVersion() {
        try {
            return installedPackage().versionName == null ? "" : installedPackage().versionName;
        } catch (Exception failure) {
            return "";
        }
    }

    JSONObject checkRelease() throws Exception {
        PackageInfo installed = installedPackage();
        if (!signerDigests(installed).equals(Collections.singleton(CERTIFICATE))) {
            throw new IllegalStateException("Unsupported build");
        }
        String current = installed.versionName == null ? "" : installed.versionName;
        if (order(current) == null) throw new IllegalStateException("Unsupported version");

        URL url = new URL("https://api.github.com/repos/B0und/anki-streak/releases/latest");
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setConnectTimeout(15_000);
        connection.setReadTimeout(15_000);
        connection.setRequestProperty("Accept", "application/vnd.github+json");
        connection.setRequestProperty("User-Agent", "AnkiStreak/" + current);
        String body;
        try {
            if (connection.getResponseCode() != 200) {
                throw new IOException("GitHub release check failed with HTTP " + connection.getResponseCode());
            }
            body = readText(connection.getInputStream());
        } finally {
            connection.disconnect();
        }

        JSONObject release = new JSONObject(body);
        String tag = release.optString("tag_name");
        if (!TAG.matcher(tag).matches()) throw new IllegalStateException("Invalid release tag");
        String version = tag.substring(1);
        if (!canOffer(version, current)) return null;

        JSONArray assets = release.optJSONArray("assets");
        JSONObject asset = null;
        if (assets != null) {
            for (int i = 0; i < assets.length(); i++) {
                JSONObject item = assets.optJSONObject(i);
                if (item != null && "Anki-Streak.apk".equals(item.optString("name"))) {
                    asset = item;
                    break;
                }
            }
        }
        if (asset == null) throw new IllegalStateException("Missing APK asset");
        String expected = "https://github.com/B0und/anki-streak/releases/download/" + tag + "/Anki-Streak.apk";
        if (!"uploaded".equals(asset.optString("state"))
            || !expected.equals(asset.optString("browser_download_url"))) {
            throw new IllegalStateException("Unexpected APK asset");
        }
        String digestField = asset.optString("digest");
        if (!digestField.startsWith("sha256:")) throw new IllegalStateException("Missing APK digest");
        String digest = digestField.substring(7);
        long size = asset.optLong("size", -1);
        if (!SHA.matcher(digest).matches() || size < 1 || size > MAX_APK_BYTES) {
            throw new IllegalStateException("Invalid APK metadata");
        }
        return new JSONObject().put("version", version).put("size", size).put("digest", digest);
    }

    private String tagFor(String version) {
        if (order(version) == null) throw new IllegalArgumentException("Invalid version");
        return "v" + version;
    }

    private File file(String version) {
        String tag = tagFor(version);
        return new File(updateDir(), tag + ".apk");
    }

    File prepare(String version, String digest, long size, boolean auto,
                 Consumer<JSONObject> progress) throws Exception {
        synchronized (Updates.class) {
            if (version == null || order(version) == null
                || digest == null || !SHA.matcher(digest).matches()
                || size < 1 || size > MAX_APK_BYTES) {
                throw new IllegalArgumentException("Invalid update");
            }
            PackageInfo installed = installedPackage();
            if (!signerDigests(installed).equals(Collections.singleton(CERTIFICATE))) {
                throw new IllegalStateException("Unsupported build");
            }
            File apk = file(version);
            File dir = apk.getParentFile();
            if (dir == null || (!dir.isDirectory() && !dir.mkdirs())) throw new IOException("Cannot create update cache");
            prune(dir, apk.getName(), null);
            if (apk.isFile() && apk.length() == size && sha256(apk).equals(digest)) {
                validateUpdate(apk, installed, version);
                return apk;
            }
            if (auto && !allowDownload()) throw new IOException("Automatic download not allowed");
            File pending = File.createTempFile("update-", ".apk", dir);
            try {
                downloadApk("v" + version, size, pending, digest, sample -> {
                    if (auto && (!allowDownload() || Thread.currentThread().isInterrupted())) {
                        throw new IllegalStateException("Cancelled");
                    }
                    progress.accept(sample);
                });
                validateUpdate(pending, installed, version);
                if (!pending.renameTo(apk)) throw new IOException("Cannot store update");
                prune(dir, apk.getName(), null);
                return apk;
            } finally {
                if (pending.exists()) pending.delete();
            }
        }
    }

    private void prune(File dir, String keepName, String installed) {
        File[] files = dir.listFiles();
        if (files == null) return;
        File root;
        try {
            root = dir.getCanonicalFile();
        } catch (IOException failure) {
            return;
        }
        for (File file : files) {
            String name = file.getName();
            if (!file.isFile() || !name.endsWith(".apk") || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0) {
                continue;
            }
            if (name.equals(keepName)) continue;
            try {
                if (!root.equals(file.getParentFile().getCanonicalFile())) continue;
            } catch (IOException failure) {
                continue;
            }
            if (keepName != null) {
                file.delete();
                continue;
            }
            long[] cached = order(name.substring(0, name.length() - 4));
            long[] current = installed == null || installed.isEmpty() ? null : order(installed);
            if (cached == null || (current != null && compare(cached, current) <= 0)) file.delete();
        }
    }

    private void validateUpdate(File file, PackageInfo installed, String version) throws Exception {
        PackageInfo apk = context.getPackageManager().getPackageArchiveInfo(file.getPath(), SIGNING_FLAGS);
        if (apk == null) throw new IllegalStateException("Invalid update package");
        if (!installed.packageName.equals(apk.packageName)) throw new IllegalStateException("Wrong package");
        if (!version.equals(apk.versionName)) throw new IllegalStateException("Wrong version");
        if (!canOffer(version, installed.versionName)) throw new IllegalStateException("Not newer");
        long candidate = apk.getLongVersionCode();
        long current = installed.getLongVersionCode();
        if (candidate < current) throw new IllegalStateException("Version code regression");
        if (!signerDigests(apk).equals(signerDigests(installed))) {
            throw new IllegalStateException("Wrong signing certificate");
        }
    }

    PackageInfo installedPackage() throws Exception {
        return context.getPackageManager().getPackageInfo(context.getPackageName(), SIGNING_FLAGS);
    }

    private static Set<String> signerDigests(PackageInfo info) throws Exception {
        Signature[] signers = info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
        java.util.Set<String> digests = new java.util.HashSet<>();
        if (signers != null) {
            for (Signature signer : signers) digests.add(hex(MessageDigest.getInstance("SHA-256").digest(signer.toByteArray())));
        }
        return digests;
    }

    private void downloadApk(String tag, long expectedSize, File file, String expectedDigest,
                             Consumer<JSONObject> progress) throws Exception {
        URL url = new URL("https://github.com/B0und/anki-streak/releases/download/" + tag + "/Anki-Streak.apk");
        for (int redirects = 0; redirects <= 4; redirects++) {
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null
                || (url.getPort() != -1 && url.getPort() != 443)) {
                throw new IOException("Unsafe update URL");
            }
            String host = url.getHost();
            if (!"github.com".equals(host) && !"release-assets.githubusercontent.com".equals(host)) {
                throw new IOException("Unexpected update host");
            }
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(30_000);
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("User-Agent", "AnkiStreak");
            try {
                int code = connection.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Missing update redirect");
                    url = new URL(url, location);
                    continue;
                }
                if (code != 200) throw new IOException("GitHub APK download failed with HTTP " + code);
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long total = 0;
                long started = SystemClock.elapsedRealtime();
                long last = started;
                try (InputStream input = connection.getInputStream(); OutputStream output = new FileOutputStream(file)) {
                    byte[] buffer = new byte[64 * 1024];
                    for (int n; (n = input.read(buffer)) != -1;) {
                        total += n;
                        if (total > expectedSize) throw new IOException("Update size mismatch");
                        digest.update(buffer, 0, n);
                        output.write(buffer, 0, n);
                        long now = SystemClock.elapsedRealtime();
                        if (now - last >= 500 || total == expectedSize) {
                            long speed = total * 1000 / Math.max(1, now - started);
                            JSONObject sample = new JSONObject().put("size", expectedSize)
                                .put("received", total).put("speed", speed);
                            progress.accept(sample);
                            last = now;
                        }
                    }
                }
                if (total != expectedSize) throw new IOException("Update size mismatch");
                if (!hex(digest.digest()).equals(expectedDigest)) throw new IOException("Update digest mismatch");
                return;
            } finally {
                connection.disconnect();
            }
        }
        throw new IOException("Too many update redirects");
    }

    private static String readText(InputStream input) throws IOException {
        try (InputStream stream = input) {
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            for (int n; (n = input.read(buffer)) != -1;) digest.update(buffer, 0, n);
        }
        return hex(digest.digest());
    }

    private static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) text.append(String.format("%02x", value & 0xff));
        return text.toString();
    }

    private static long[] order(String version) {
        if (version == null) return null;
        String normal = version.startsWith("v") ? version.substring(1) : version;
        java.util.regex.Matcher match = TAG.matcher("v" + normal);
        if (!match.matches()) return null;
        try {
            return new long[]{
                Long.parseLong(match.group(1)),
                Long.parseLong(match.group(2)),
                Long.parseLong(match.group(3))
            };
        } catch (NumberFormatException failure) {
            return null;
        }
    }

    private static int compare(long[] left, long[] right) {
        for (int i = 0; i < 3; i++) {
            int compared = Long.compare(left[i], right[i]);
            if (compared != 0) return compared;
        }
        return 0;
    }

    private static boolean canOffer(String candidate, String installed) {
        long[] next = order(candidate);
        long[] current = order(installed);
        return next != null && current != null && compare(next, current) > 0;
    }
}
