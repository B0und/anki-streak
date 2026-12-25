package com.ankistreak.anime

import android.content.Context
import android.content.ContextWrapper
import com.longbridge.nsh.NshPackage
import com.longbridge.nsh.NshView
import java.io.File
import java.nio.file.Files
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

// NSH 0.11's loadAssetBundle runs downloaded signed packages on trial when the
// asset bundle ships nsh-updater.json. Headless bundled policies must run only
// the APK's interface without starting or advancing an OTA trial, so they get
// an empty support directory that never holds downloaded packages.
private suspend fun <T> runHeadlessPolicy(
  app: Context, parameter: String, result: String, input: JSONObject, timeout: Long,
  pkg: NshPackage?, filesName: String, decode: (Any?) -> T
): T = withContext(Dispatchers.Main) {
  val answer = CompletableDeferred<T>()
  val context = if (pkg != null) app else {
    val files = File(app.filesDir, filesName)
    Files.createDirectories(files.toPath())
    object : ContextWrapper(app) {
      override fun getFilesDir(): File = files
    }
  }
  val view = NshView(context)
  try {
    check(view.setGrantedCapabilities("""{"host":["$result"]}"""))
    check(view.setParams(JSONObject().put(parameter, input)))
    view.setErrorListener { answer.completeExceptionally(IllegalStateException("$parameter failed")) }
    view.handle(result) { data, reply ->
      runCatching { decode(data) }.fold(answer::complete, answer::completeExceptionally)
      reply.resolve(null)
    }
    // NSH defers engine startup until the first non-empty layout.
    view.layout(0, 0, 8, 8)
    if (pkg == null) check(view.loadAssetBundle("nsh")) else view.runPackage(pkg)
    withTimeout(timeout) { answer.await() }
  } finally { view.destroy() }
}

// Workers call from a background thread. Only the NSH view needs the main dispatcher.
internal fun <T> runPolicy(
  app: Context, parameter: String, result: String, input: JSONObject, timeout: Long,
  pkg: NshPackage?, decode: (Any?) -> T
): T = runBlocking {
  runHeadlessPolicy(app, parameter, result, input, timeout, pkg, "nsh-bundled", decode)
}

// Background update checks use the trusted APK bundle with their own isolated
// cache; a broken accepted OTA must never be able to disable them.
internal suspend fun runUpdateJob(app: Context, timeout: Long): Boolean =
  runHeadlessPolicy(
    app, "updateJob", "updateJob", JSONObject(), timeout,
    null, BUNDLED_UPDATE_DIR
  ) { data ->
    ((data as? Map<*, *>)?.get("ok") as? Boolean) ?: error("Invalid update job result")
  }
