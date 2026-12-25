package com.ankistreak.anime

import android.content.Context
import java.io.DataInputStream
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import org.json.JSONObject

private const val UPDATES_DIR = "nsh"
private const val CURRENT_PACKAGE = "current.nshpkg"
private const val REJECTED_PACKAGE = "current.nshpkg.rejected"
private const val TRYING_PACKAGE = "trying.nshpkg"
private const val NEXT_PACKAGE = "next.nshpkg"

private fun updatesDir(app: Context): Path {
  val root = app.filesDir.toPath()
  return root.resolve(UPDATES_DIR).resolve(app.packageName).resolve("updates")
}

class Updates(private val context: Context) {
  private val preferences get() = context.getSharedPreferences("app-updates", Context.MODE_PRIVATE)

  val automatic get() = preferences.getBoolean("unmetered", true)

  fun setAutomatic(enabled: Boolean) {
    preferences.edit().putBoolean("unmetered", enabled).apply()
  }
}

private fun packageBuild(file: Path): Long? = runCatching {
  DataInputStream(Files.newInputStream(file)).use { input ->
    if (input.readInt() != 0x4e534850) return@use null
    input.readInt()
    val length = Integer.reverseBytes(input.readInt())
    if (length !in 1..16 * 1024 * 1024) return@use null
    val header = ByteArray(length)
    input.readFully(header)
    JSONObject(String(header, Charsets.UTF_8)).getJSONObject("app").getLong("build")
  }
}.getOrNull()

internal fun quarantineCurrentPackage(app: Context): Boolean = synchronized(Updates::class.java) {
  val updates = updatesDir(app)
  val current = updates.resolve(CURRENT_PACKAGE)
  if (!Files.isRegularFile(current)) return false
  val rejected = updates.resolve(REJECTED_PACKAGE)
  runCatching {
    Files.move(current, rejected, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
  }.isSuccess
}

internal data class PackageLaunchState(
  val accepted: Boolean,
  val rejectedBuild: Long?,
  val skipPackages: Boolean,
)

internal fun packageLaunchState(app: Context): PackageLaunchState {
  val updates = updatesDir(app)
  val current = Files.isRegularFile(updates.resolve(CURRENT_PACKAGE))
  val pending = Files.isRegularFile(updates.resolve(NEXT_PACKAGE)) ||
    Files.isRegularFile(updates.resolve(TRYING_PACKAGE))
  val rejected = updates.resolve(REJECTED_PACKAGE)
  if (current) {
    runCatching { Files.deleteIfExists(rejected) }
    return PackageLaunchState(!pending, null, false)
  }
  if (pending) return PackageLaunchState(false, null, false)
  if (!Files.isRegularFile(rejected)) return PackageLaunchState(false, null, false)
  val build = packageBuild(rejected)?.takeIf { it > 0L }
  return PackageLaunchState(false, build, build == null)
}
