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

internal fun pruneUpdates(dir: File, installed: String) {
  val candidates = dir.listFiles().orEmpty().filter { file ->
    val tag = file.name.removeSuffix(".apk")
    if (!file.isFile || file.extension != "apk") return@filter false
    if (tag.startsWith("update-")) {
      file.delete()
      return@filter false
    }
    releaseTag.matches(tag) && releaseOrder(tag.drop(1)) != null
  }
  for (channel in candidates.groupBy { it.name.contains("-beta.") }.values) {
    val latest = channel.filter { canOffer(it.nameWithoutExtension.drop(1), installed) }
      .maxWithOrNull { a, b -> compareRelease(a.nameWithoutExtension.drop(1), b.nameWithoutExtension.drop(1)) }
    channel.filter { it != latest }.forEach { it.delete() }
  }
}

class Updates(private val context: Context) {
  private val preferences get() = context.getSharedPreferences("app-updates", Context.MODE_PRIVATE)
  private val cacheLock = Any()
  val automatic get() = preferences.getBoolean("unmetered", true)
  private fun connectivity() = context.getSystemService(android.net.ConnectivityManager::class.java)
  fun allowDownload() = automatic && connectivity()?.isActiveNetworkMetered == false
  private fun isOnline() = connectivity()?.activeNetwork != null

  private fun verifiedKey(tag: String) = "verified-apk-$tag"
  private fun verifiedValue(digest: String, size: Long) = "$digest:$size"

  private fun recordVerifiedLocked(tag: String, digest: String, size: Long) {
    preferences.edit().putString(verifiedKey(tag), verifiedValue(digest, size)).apply()
  }

  private fun forgetVerifiedLocked(tag: String) {
    preferences.edit().remove(verifiedKey(tag)).apply()
  }

  private fun cachedDigest(tag: String): Pair<String, Long>? {
    val stored = preferences.getString(verifiedKey(tag), null) ?: return null
    val digest = stored.substringBefore(':')
    val size = stored.substringAfter(':').toLongOrNull() ?: return null
    if (!sha256Hex.matches(digest) || size !in 1..MAX_APK_BYTES) return null
    return digest to size
  }

  private fun sha256(file: File): String {
    val hash = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { stream ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val count = stream.read(buffer)
        if (count < 0) break
        hash.update(buffer, 0, count)
      }
    }
    return hash.digest().toHex()
  }

  private fun invalidateStale(tag: String, digest: String, size: Long) = synchronized(cacheLock) {
    val apk = file(tag)
    if (!apk.isFile) {
      forgetVerifiedLocked(tag)
      return@synchronized
    }
    val expected = verifiedValue(digest, size)
    val matches = apk.length() == size && when {
      preferences.getString(verifiedKey(tag), null) == expected -> true
      else -> runCatching { sha256(apk) == digest }.getOrDefault(false)
    }
    if (matches) {
      if (preferences.getString(verifiedKey(tag), null) != expected) recordVerifiedLocked(tag, digest, size)
    } else {
      apk.delete()
      forgetVerifiedLocked(tag)
    }
  }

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

  fun cleanCache() = synchronized(Updates::class.java) {
    pruneUpdates(File(context.cacheDir, "app-update"), installedPackage().versionName.orEmpty())
  }

  fun prepareInstalledChannel() {
    if (!allowDownload()) return
    val stable = !installedPackage().versionName.orEmpty().contains("-beta.")
    val release = checkRelease(stable)
    if (allowDownload()) prepareRelease(release, true) {}
  }

  @Volatile private var offered: org.json.JSONObject? = null

  fun checkRelease(stable: Boolean): org.json.JSONObject {
    val installed = installedPackage()
    require(installed.signerDigests() == setOf(RELEASE_CERTIFICATE))
    val api = "https://api.github.com/repos/B0und/anki-streak/releases"
    val request = URI(api + if (stable) "/latest" else "?per_page=100").toURL().openConnection() as HttpsURLConnection
    request.connectTimeout = 15000
    request.readTimeout = 15000
    val body = try { request.inputStream.bufferedReader().use { it.readText() } } finally { request.disconnect() }
    val current = installed.versionName.orEmpty()
    val releases = if (stable) listOf(org.json.JSONObject(body)) else {
      val list = org.json.JSONArray(body)
      (0 until list.length()).map { list.getJSONObject(it) }
    }
    val release = releases.filter {
      val tag = it.optString("tag_name")
      tag.startsWith("v") && tag.contains("-beta.") != stable &&
        it.optBoolean("prerelease") != stable && !it.optBoolean("draft") && canOffer(tag.drop(1), current)
    }.maxWithOrNull { a, b ->
      compareRelease(a.getString("tag_name").drop(1), b.getString("tag_name").drop(1))
    } ?: error("current")
    val tag = release.getString("tag_name")
    val assets = release.getJSONArray("assets")
    val asset = (0 until assets.length()).map { assets.getJSONObject(it) }.single { it.getString("name") == "Anki-Streak.apk" }
    require(asset.getString("state")=="uploaded" && asset.getString("browser_download_url")=="https://github.com/B0und/anki-streak/releases/download/$tag/Anki-Streak.apk")
    require(!release.getBoolean("draft") && release.getBoolean("prerelease")!=stable)
    val digest = asset.getString("digest").removePrefix("sha256:")
    val size = asset.getLong("size")
    require(sha256Hex.matches(digest) && size in 1..MAX_APK_BYTES)
    val notes = release.optString("body").lineSequence().map { it.trim() }
      .filter { it.startsWith("- ") }.take(3).joinToString("\n") { "• " + it.drop(2).replace("**", "") }.take(460)
    val result = org.json.JSONObject().put("version",tag.drop(1)).put("size",size).put("digest",digest).put("notes",notes)
    invalidateStale(tag, digest, size)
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
    require(releaseTag.matches(tag) && version.contains("-beta.") != stable) { "current" }
    if (isOnline()) {
      val fresh = try {
        checkRelease(stable).also { if (it.getString("version") != version) error("current") }
      } catch (error: Exception) {
        if (error.message == "current") throw error
        if (error !is java.io.IOException) throw error
        null
      }
      if (fresh != null) return prepareRelease(fresh, auto, progress)
    }
    val cached = runCatching { verifiedFile(tag) }
    cached.getOrNull()?.let { return it }
    val release = offered?.takeIf { it.getString("version") == version && version.contains("-beta.") != stable }
    if (release != null) return prepareRelease(release, auto, progress)
    return cached.getOrThrow()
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
    pruneUpdates(dir, installed.versionName.orEmpty())
    val cached = synchronized(cacheLock) {
      if (apk.isFile && apk.length() == size && sha256(apk) == digest) {
        validateUpdate(apk, installed, tag)
        recordVerifiedLocked(tag, digest, size)
        apk
      } else {
        if (apk.exists()) apk.delete()
        forgetVerifiedLocked(tag)
        null
      }
    }
    if (cached != null) return cached
    val pending = File.createTempFile("update-", ".apk", dir)
    try {
      if (auto) check(allowDownload())
      downloadApk(tag,size,pending,digest) { sample ->
        if (auto) check(allowDownload() && !Thread.currentThread().isInterrupted)
        progress(sample)
      }
      validateUpdate(pending, installed, tag)
      synchronized(cacheLock) {
        check(pending.renameTo(apk))
        recordVerifiedLocked(tag, digest, size)
      }
      pruneUpdates(dir, installed.versionName.orEmpty())
      check(apk.isFile)
      return apk
    } finally { pending.delete() }
  }

  fun verifiedFile(tag: String): File = synchronized(cacheLock) {
    val apk = file(tag)
    val installed = installedPackage()
    require(installed.signerDigests() == setOf(RELEASE_CERTIFICATE))
    validateUpdate(apk, installed, tag)
    cachedDigest(tag)?.let { (digest, size) ->
      require(apk.length() == size && sha256(apk) == digest)
    }
    apk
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

private fun downloadApk(
  tag: String, expectedSize: Long, file: File, expectedDigest: String, progress: (org.json.JSONObject) -> Unit
) {
  var url = URI("https://github.com/B0und/anki-streak/releases/download/$tag/Anki-Streak.apk")
  repeat(4) {
    require(url.scheme == "https" && url.userInfo == null && url.port == -1)
    require(url.host == "github.com" || url.host == "release-assets.githubusercontent.com")
    val connection = url.toURL().openConnection() as HttpsURLConnection
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 15_000
    connection.readTimeout = 30_000
    connection.setRequestProperty("Accept-Encoding", "identity")
    try {
      when (connection.responseCode) {
        301, 302, 303, 307, 308 -> {
          url = url.resolve(requireNotNull(connection.getHeaderField("Location")))
        }
        200 -> {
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
        else -> error("GitHub APK download failed with HTTP ${connection.responseCode}")
      }
    } finally {
      connection.disconnect()
    }
  }
  error("Too many APK download redirects")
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
      val retry = runCatching { Updates(applicationContext).prepareInstalledChannel() }
        .exceptionOrNull() is java.io.IOException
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
