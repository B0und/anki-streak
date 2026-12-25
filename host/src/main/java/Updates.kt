package com.ankistreak.anime

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import java.io.DataInputStream
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

private const val UPDATE_JOB_ID = 717044
private const val UPDATE_JOB_INTERVAL_MS = 6 * 60 * 60 * 1000L
private const val UPDATE_JOB_TIMEOUT_MS = 5 * 60 * 1000L
internal const val BUNDLED_UPDATE_DIR = "nsh-update-job"
private const val UPDATES_DIR = "nsh"
private const val CURRENT_PACKAGE = "current.nshpkg"
private const val REJECTED_PACKAGE = "current.nshpkg.rejected"
private const val TRYING_PACKAGE = "trying.nshpkg"
private const val NEXT_PACKAGE = "next.nshpkg"
private val verifiedDownload = Regex("download-[0-9a-f]{64}")

private fun updatesDir(app: Context, prefix: String? = null): Path {
  val root = app.filesDir.toPath().let { if (prefix == null) it else it.resolve(prefix) }
  return root.resolve(UPDATES_DIR).resolve(app.packageName).resolve("updates")
}

class Updates(private val context: Context) {
  private val preferences get() = context.getSharedPreferences("app-updates", Context.MODE_PRIVATE)

  val automatic get() = preferences.getBoolean("unmetered", true)

  fun setAutomatic(enabled: Boolean) {
    preferences.edit().putBoolean("unmetered", enabled).apply()
    schedule()
  }

  fun schedule() {
    val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
    val component = ComponentName(context, UpdateJob::class.java)
    if (!automatic) scheduler.cancel(UPDATE_JOB_ID)
    else if (scheduler.getPendingJob(UPDATE_JOB_ID)?.service != component) {
      runCatching {
        scheduler.schedule(JobInfo.Builder(UPDATE_JOB_ID, component)
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
          .setPeriodic(UPDATE_JOB_INTERVAL_MS)
          .setPersisted(true).build())
      }
    }
  }

  // Background downloads stay reusable in the foreground. Both directories
  // share app-private storage, so a hardlink publishes the verified APK
  // atomically under its digest name.
  fun reuseBundledCache() = synchronized(Updates::class.java) {
    val bundled = updatesDir(context, BUNDLED_UPDATE_DIR)
    if (!Files.isDirectory(bundled)) return@synchronized
    val foreground = updatesDir(context)
    Files.newDirectoryStream(bundled).use { entries ->
      for (source in entries) {
        val name = source.fileName.toString()
        if (!verifiedDownload.matches(name) ||
          !Files.isRegularFile(source, LinkOption.NOFOLLOW_LINKS)) continue
        val target = foreground.resolve(name)
        if (Files.exists(target, LinkOption.NOFOLLOW_LINKS)) continue
        runCatching {
          Files.createDirectories(foreground)
          Files.createLink(target, source)
        }
      }
    }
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

class UpdateJob : JobService() {
  private var scope: CoroutineScope? = null

  override fun onStartJob(params: JobParameters): Boolean {
    val app = applicationContext
    val updates = Updates(app)
    if (!updates.automatic) return false
    val activeScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    scope = activeScope
    activeScope.launch {
      var ok = false
      try {
        ok = runUpdateJob(app, UPDATE_JOB_TIMEOUT_MS)
      } catch (_: TimeoutCancellationException) {
        // The internal timeout only stops the policy view; finish the active
        // job with retry instead of cancelling the job coroutine.
      } catch (failure: Throwable) {
        if (failure is CancellationException) throw failure
        Reporting.failure("updates.job", failure)
      } finally {
        withContext(NonCancellable + Dispatchers.IO) {
          runCatching { updates.reuseBundledCache() }
            .onFailure { Reporting.failure("updates.job.cache", it) }
        }
      }
      if (isActive) jobFinished(params, !ok)
    }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    scope?.cancel()
    scope = null
    return true
  }

  override fun onDestroy() {
    scope?.cancel()
    scope = null
    super.onDestroy()
  }
}
