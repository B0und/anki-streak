package com.ankistreak.anime

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.net.URI
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection
import org.json.JSONArray
import org.json.JSONObject

private const val RELEASE_CERTIFICATE = "15ccfdb1ab164994b925cbe9667218be7073815cf7892af5c43300fed06e9a13"
private const val MAX_APK_BYTES = 128L * 1024 * 1024
private val releaseTag = Regex("v[0-9]+\\.[0-9]+\\.[0-9]+(?:-beta\\.[1-9][0-9]*)?")
private val sha256Hex = Regex("[0-9a-f]{64}")

class ApkUpdateProvider : FileProvider()


internal fun releaseOrder(version: String): List<Long>? {
  if (!releaseTag.matches("v$version")) return null
  return (version.substringBefore('-').split('.') + version.substringAfter("-beta.", "0"))
    .map { it.toLongOrNull() ?: return null }
}

internal fun compareRelease(left: String, right: String): Int {
  val a = requireNotNull(releaseOrder(left))
  val b = requireNotNull(releaseOrder(right))
  for (i in a.indices) if (a[i] != b[i]) return a[i].compareTo(b[i])
  return 0
}

internal fun canOffer(candidate: String, installed: String): Boolean {
  if (releaseOrder(candidate) == null || releaseOrder(installed) == null) return false
  if (candidate.contains("-beta.")) return compareRelease(candidate, installed) > 0
  val order = compareRelease(candidate, installed.substringBefore('-'))
  return order > 0 || (order == 0 && installed.contains("-beta."))
}

class Updates(private val context: Context) {
  private val preferences get() = context.getSharedPreferences("app-updates", Context.MODE_PRIVATE)
  val automatic get() = preferences.getBoolean("unmetered", true)
  fun allowDownload() = automatic &&
    context.getSystemService(android.net.ConnectivityManager::class.java)?.isActiveNetworkMetered == false

  fun setAutomatic(enabled: Boolean) {
    preferences.edit().putBoolean("unmetered", enabled).apply()
    schedule()
  }

  fun schedule() {
    val scheduler = context.getSystemService(android.app.job.JobScheduler::class.java) ?: return
    val jobId = 717044
    val component = android.content.ComponentName(context, UpdateJob::class.java)
    if (!automatic) scheduler.cancel(jobId)
    else if (scheduler.getPendingJob(jobId)?.service != component) {
      runCatching {
        scheduler.schedule(android.app.job.JobInfo.Builder(jobId, component)
          .setRequiredNetworkType(android.app.job.JobInfo.NETWORK_TYPE_UNMETERED)
          .setPeriodic(java.util.concurrent.TimeUnit.HOURS.toMillis(6))
          .setPersisted(true).build())
      }
    }
  }

  private fun prune(dir: File, installed: String) {
    val files = dir.listFiles().orEmpty()
      .filter { it.isFile && it.extension == "apk" }
      .map { it.name }
    if (files.isEmpty()) return
    val policy = evaluateUpdater(context, JSONObject()
      .put("op", "prune").put("installed", installed).put("files", JSONArray(files)))
    val remove = policy.optJSONArray("remove") ?: return
    val root = dir.canonicalFile
    for (i in 0 until remove.length()) {
      val name = remove.optString(i)
      if (!name.endsWith(".apk") || name.contains('/') || name.contains('\\')) continue
      val candidate = File(dir, name)
      if (candidate.parentFile?.canonicalFile == root) candidate.delete()
    }
  }

  fun cleanCache() = synchronized(Updates::class.java) {
    prune(File(context.cacheDir, "app-update"), installedPackage().versionName.orEmpty())
  }

  fun prepareInstalledChannel() {
    if (!allowDownload()) return
    val stable = evaluateUpdater(context, JSONObject()
      .put("op", "channel").put("installed", installedPackage().versionName.orEmpty()))
      .getBoolean("stable")
    val release = checkRelease(stable)
    if (allowDownload()) prepareRelease(release, true) {}
  }

  @Volatile private var offered: org.json.JSONObject? = null

  fun checkRelease(stable: Boolean): org.json.JSONObject {
    val installed = installedPackage()
    require(installed.signerDigests() == setOf(RELEASE_CERTIFICATE))
    val current = installed.versionName.orEmpty()
    val channel = evaluateUpdater(context, JSONObject()
      .put("op", "channel").put("installed", current)
      .put("requested", if (stable) "stable" else "beta"))
    require(channel.getBoolean("stable") == stable)
    val api = "https://api.github.com/repos/B0und/anki-streak/releases" + channel.getString("releasesPath")
    val request = URI(api).toURL().openConnection() as HttpsURLConnection
    request.connectTimeout = 15000
    request.readTimeout = 15000
    val body = try { request.inputStream.bufferedReader().use { it.readText() } } finally { request.disconnect() }
    val selected = evaluateUpdater(context, JSONObject()
      .put("op", "select").put("stable", stable).put("installed", current).put("body", body))
    if (selected.optString("kind") == "current") error("current")
    require(selected.getString("kind") == "release")
    val version = selected.getString("version")
    val tag = "v$version"
    require(releaseTag.matches(tag) && version.contains("-beta.") != stable)
    require(canOffer(version, current))
    val asset = selected.getJSONObject("asset")
    require(asset.optString("name") == "Anki-Streak.apk")
    require(asset.optString("state") == "uploaded" &&
      asset.optString("browser_download_url") == "https://github.com/B0und/anki-streak/releases/download/$tag/Anki-Streak.apk")
    val digest = asset.optString("digest").removePrefix("sha256:")
    val size = asset.optLong("size")
    require(sha256Hex.matches(digest) && size in 1..MAX_APK_BYTES)
    val notes = selected.optString("notes")
    val result = JSONObject().put("version", version).put("size", size).put("digest", digest).put("notes", notes)
    offered = result
    return result
  }

  private fun prepareRelease(release: org.json.JSONObject, auto: Boolean, progress: (org.json.JSONObject) -> Unit): File {
    val tag = "v"+release.getString("version")
    val size = release.getLong("size")
    val digest = release.getString("digest")
    return prepare(tag, digest, size, auto, progress)
  }

  fun download(stable: Boolean, version: String, auto: Boolean = false, progress: (org.json.JSONObject) -> Unit): File {
    val tag = "v$version"
    val previous = offered?.takeIf { it.optString("version") == version }
    // Automatic preparation immediately follows a release check. A manual install
    // can happen much later, after the same tag has received a refreshed APK.
    val cached = releaseTag.matches(tag) && file(tag).isFile
    val source = evaluateUpdater(context, JSONObject()
      .put("op", "source").put("auto", auto).put("stable", stable).put("version", version)
      .put("offeredVersion", previous?.optString("version") ?: JSONObject.NULL)
      .put("cached", cached))
    val release = when (source.getString("action")) {
      "useOffered" -> requireNotNull(previous)
      "check", "checkOrFallback" -> try {
        checkRelease(stable)
      } catch (failure: java.io.IOException) {
        if (previous == null || !file(tag).isFile) throw failure
        previous
      }
      else -> error("current")
    }
    if (release.optString("version") != version) error("current")
    return prepareRelease(release, auto, progress)
  }

  fun file(tag: String): File {
    require(releaseTag.matches(tag))
    return File(context.cacheDir, "app-update/$tag.apk")
  }

  fun prepare(tag: String, digest: String, size: Long, auto: Boolean, progress: (org.json.JSONObject) -> Unit): File = synchronized(Updates::class.java) {
    require(sha256Hex.matches(digest) && size in 1..MAX_APK_BYTES)
    val installed = installedPackage()
    require(installed.signerDigests() == setOf(RELEASE_CERTIFICATE))
    val apk = file(tag)
    val dir = requireNotNull(apk.parentFile).apply { mkdirs() }
    prune(dir, installed.versionName.orEmpty())
    if (apk.isFile && apk.length() == size) {
      val hash = MessageDigest.getInstance("SHA-256")
      apk.inputStream().use { stream ->
        val buffer = ByteArray(64 * 1024)
        while (true) {
          val count = stream.read(buffer)
          if (count < 0) break
          hash.update(buffer, 0, count)
        }
      }
      if (hash.digest().toHex() == digest) {
        validateUpdate(apk, installed, tag)
        return apk
      }
    }
    val pending = File.createTempFile("update-", ".apk", dir)
    try {
      if (auto) check(allowDownload())
      downloadApk(tag,size,pending,digest) { sample ->
        if (auto) check(allowDownload() && !Thread.currentThread().isInterrupted)
        progress(sample)
      }
      validateUpdate(pending, installed, tag)
      check(pending.renameTo(apk))
      prune(dir, installed.versionName.orEmpty())
      check(apk.isFile)
      return apk
    } finally { pending.delete() }
  }

  fun canUpdate(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
    installedPackage().signerDigests() == setOf(RELEASE_CERTIFICATE)

  private fun validateUpdate(file: File, installed: PackageInfo, tag: String) {
    @Suppress("DEPRECATION")
    val apk = requireNotNull(context.packageManager.getPackageArchiveInfo(file.path, signingFlags))
    require(apk.packageName == installed.packageName)
    require(apk.versionName == tag.removePrefix("v"))
    val candidateCode = PackageInfoCompat.getLongVersionCode(apk)
    val installedCode = PackageInfoCompat.getLongVersionCode(installed)
    val candidateVersion = apk.versionName.orEmpty()
    val installedVersion = installed.versionName.orEmpty()
    val sameSeries = candidateVersion.substringBefore('-') == installedVersion.substringBefore('-')
    require(canOffer(candidateVersion, installedVersion))
    require(candidateCode > installedCode || (sameSeries && candidateCode == installedCode))
    require(apk.signerDigests() == installed.signerDigests())
  }

  @Suppress("DEPRECATION")
  private fun installedPackage(): PackageInfo =
    context.packageManager.getPackageInfo(context.packageName, signingFlags)

}

private const val MAX_APK_REDIRECTS = 3
private val redirectStatuses = setOf(301, 302, 303, 307, 308)

private fun downloadApk(
  tag: String, expectedSize: Long, file: File, expectedDigest: String, progress: (org.json.JSONObject) -> Unit
) {
  var url = URI("https://github.com/B0und/anki-streak/releases/download/$tag/Anki-Streak.apk")
  var redirects = 0
  while (true) {
    require(url.scheme == "https" && url.userInfo == null && url.port == -1)
    require(url.host == "github.com" || url.host == "release-assets.githubusercontent.com")
    val connection = url.toURL().openConnection() as HttpsURLConnection
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 15_000
    connection.readTimeout = 30_000
    connection.setRequestProperty("Accept-Encoding", "identity")
    try {
      val status = connection.responseCode
      when {
        status in redirectStatuses -> {
          // Redirects and progress stay native: a policy call per hop or chunk would start a
          // JavaScript engine for every one of them.
          if (redirects >= MAX_APK_REDIRECTS) error("Too many APK download redirects")
          url = url.resolve(requireNotNull(connection.getHeaderField("Location")))
          redirects += 1
        }
        status == 200 -> {
          val digest = MessageDigest.getInstance("SHA-256")
          var total = 0L
          val started = android.os.SystemClock.elapsedRealtime()
          var last = started
          connection.inputStream.use { input ->
            file.outputStream().use { output ->
              val buffer = ByteArray(64 * 1024)
              while (true) {
                val bytes = input.read(buffer)
                if (bytes == -1) break
                total += bytes
                check(total <= expectedSize)
                digest.update(buffer, 0, bytes)
                output.write(buffer, 0, bytes)
                val now = android.os.SystemClock.elapsedRealtime()
                if (now-last >= 500 || total == expectedSize) {
                  progress(org.json.JSONObject().put("size",expectedSize).put("received",total).put("speed",total*1000/maxOf(1L,now-started)))
                  last=now
                }
              }
            }
          }
          check(total == expectedSize && digest.digest().toHex() == expectedDigest)
          return
        }
        else -> error("GitHub APK download failed with HTTP $status")
      }
    } finally {
      connection.disconnect()
    }
  }
}

private val signingFlags: Int
  @Suppress("DEPRECATION")
  get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
    PackageManager.GET_SIGNING_CERTIFICATES
  } else {
    PackageManager.GET_SIGNATURES
  }

@Suppress("DEPRECATION")
private fun PackageInfo.signerDigests(): Set<String> {
  val signers = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
    signingInfo?.apkContentsSigners
  } else {
    signatures
  }
  return signers.orEmpty().mapTo(mutableSetOf()) { signer ->
    MessageDigest.getInstance("SHA-256").digest(signer.toByteArray()).toHex()
  }
}

private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }

class UpdateJob : android.app.job.JobService() {
  private var thread: Thread? = null

  override fun onStartJob(params: android.app.job.JobParameters): Boolean {
    val handler = android.os.Handler(mainLooper)
    thread = kotlin.concurrent.thread(name = "update-prefetch") {
      val worker = Thread.currentThread()
      val outcome = try {
        Updates(applicationContext).prepareInstalledChannel()
        "ok"
      } catch (_: java.io.IOException) {
        "io"
      } catch (_: InterruptedException) {
        "cancelled"
      } catch (_: Throwable) {
        "other"
      }
      val retry = runCatching {
        evaluateUpdater(applicationContext, JSONObject().put("op", "job").put("outcome", outcome))
          .getBoolean("reschedule")
      }.getOrDefault(outcome == "io")
      handler.post {
        if (worker === thread) {
          thread = null
          jobFinished(params, retry)
        }
      }
    }
    return true
  }

  override fun onStopJob(params: android.app.job.JobParameters): Boolean {
    thread?.interrupt()
    thread = null
    return true
  }
}
