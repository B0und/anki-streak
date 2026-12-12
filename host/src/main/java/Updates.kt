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


class Updates(private val context: Context) {
  @Volatile private var offered: org.json.JSONObject? = null

  fun checkRelease(stable: Boolean): org.json.JSONObject {
    val installed = installedPackage()
    require(installed.signerDigests() == setOf(RELEASE_CERTIFICATE))
    val api = "https://api.github.com/repos/B0und/anki-streak/releases"
    val request = URI(api + if (stable) "/latest" else "?per_page=100").toURL().openConnection() as HttpsURLConnection
    request.connectTimeout = 15000
    request.readTimeout = 15000
    val body = try { request.inputStream.bufferedReader().use { it.readText() } } finally { request.disconnect() }
    val release = if (stable) org.json.JSONObject(body) else {
      val list = org.json.JSONArray(body)
      val prefix = "v" + installed.versionName!!.substringBefore("-beta.") + "-beta."
      val current = installed.versionName!!.substringAfterLast(".").toLong()
      (0 until list.length()).map { list.getJSONObject(it) }.filter {
        it.getString("tag_name").startsWith(prefix) && it.getBoolean("prerelease") && !it.getBoolean("draft")
      }.filter { (it.getString("tag_name").removePrefix(prefix).toLongOrNull() ?: 0) > current }
        .maxByOrNull { it.getString("tag_name").removePrefix(prefix).toLong() } ?: error("current")
    }
    val tag = release.getString("tag_name")
    require(releaseTag.matches(tag) && tag.contains("-beta.") != stable)
    val assets = release.getJSONArray("assets")
    val asset = (0 until assets.length()).map { assets.getJSONObject(it) }.single { it.getString("name") == "Anki-Streak.apk" }
    require(asset.getString("state")=="uploaded" && asset.getString("browser_download_url")=="https://github.com/B0und/anki-streak/releases/download/$tag/Anki-Streak.apk")
    require(!release.getBoolean("draft") && release.getBoolean("prerelease")!=stable)
    val digest = asset.getString("digest").removePrefix("sha256:")
    val size = asset.getLong("size")
    require(sha256Hex.matches(digest) && size in 1..MAX_APK_BYTES)
    val notes = release.optString("body").lineSequence().map { it.trim() }
      .filter { it.startsWith("- ") }.take(3).joinToString("\n") { "• " + it.drop(2).replace("**", "") }.take(460)
    return org.json.JSONObject().put("version",tag.drop(1)).put("size",size).put("digest",digest).put("notes",notes)
      .also { offered = it }
  }

  fun download(stable: Boolean, version: String, progress: (org.json.JSONObject) -> Unit): File {
    val installed = installedPackage()
    val release = offered?.takeIf { it.getString("version") == version && version.contains("-beta.") != stable }
      ?: checkRelease(stable)
    if (release.getString("version") != version) error("current")
    val tag = "v"+release.getString("version")
    val size = release.getLong("size")
    val digest = release.getString("digest")
    val dir = File(context.cacheDir,"app-update").apply { mkdirs() }
    val apk = File(dir,"Anki-Streak.apk")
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
      downloadApk(tag,size,pending,digest,progress)
      validateUpdate(pending, installed, tag)
      check(pending.renameTo(apk))
      return apk
    } finally { pending.delete() }
  }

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
    require(candidateVersion != installedVersion)
    if (candidateCode == installedCode) {
      require(sameSeries)
      val previousBeta = installedVersion.substringAfter("-beta.", "").toLongOrNull()
      val nextBeta = candidateVersion.substringAfter("-beta.", "").toLongOrNull()
      require(previousBeta == null || nextBeta == null || nextBeta > previousBeta)
    } else {
      require(candidateCode > installedCode)
    }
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
