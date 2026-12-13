package expo.modules.ankiactivity

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private const val DOWNLOAD_PROGRESS_EVENT = "downloadProgress"
private const val APK_MIME_TYPE = "application/vnd.android.package-archive"
class AppUpdateModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AppUpdate")
    Events(DOWNLOAD_PROGRESS_EVENT)

    Function("getInstalledBuild") {
      val updates = Updates(context)
      if (updates.canUpdate()) updates.schedule()
      @Suppress("DEPRECATION")
      val version = context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()
      mapOf("version" to version, "canUpdate" to updates.canUpdate(), "automatic" to updates.automatic)
    }

    Function("setAutomatic") { enabled: Boolean -> Updates(context).setAutomatic(enabled) }
    Function("canPrefetch") { Updates(context).allowDownload() }
    Function("canInstallUpdates") {
      canInstallUpdates()
    }

    AsyncFunction("openInstallSettings") {
      val activity = requireNotNull(appContext.currentActivity)
      check(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
      activity.startActivity(
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
      )
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("downloadUpdate") Coroutine { tag: String, digest: String, size: Long, auto: Boolean ->
      withContext(Dispatchers.IO) {
        Updates(context).prepare(tag, digest, size, auto) { sample ->
          reportProgress(tag, sample.getLong("received"), sample.getLong("speed"))
        }
        Unit
      }
    }

    AsyncFunction("installUpdate") Coroutine { tag: String ->
      val uri = withContext(Dispatchers.IO) {
        check(canInstallUpdates())
        val apk = Updates(context).verifiedFile(tag)
        FileProvider.getUriForFile(context, "${context.packageName}.apk-update", apk)
      }
      withContext(Dispatchers.Main) {
        requireNotNull(appContext.currentActivity).startActivity(
          Intent(Intent.ACTION_VIEW).setDataAndType(uri, APK_MIME_TYPE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        )
      }
    }
  }

  private fun reportProgress(tag: String, bytesReceived: Long, bytesPerSecond: Long) {
    sendEvent(DOWNLOAD_PROGRESS_EVENT, mapOf(
      "tag" to tag, "bytesReceived" to bytesReceived, "bytesPerSecond" to bytesPerSecond,
    ))
  }

  private fun canInstallUpdates(): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && context.packageManager.canRequestPackageInstalls()

  private val context: Context
    get() = requireNotNull(appContext.reactContext)
}
