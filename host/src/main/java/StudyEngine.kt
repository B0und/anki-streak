package com.ankistreak.anime

import android.content.Context
import com.longbridge.nsh.NshPackage
import com.longbridge.nsh.NshTrust
import com.longbridge.nsh.NshView
import java.io.File
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

// Only the foreground PackageLauncher may start or promote a trial. NSH 0.9.0
// atomically renames a healthy package to current.nshpkg in the app's updates dir.
private fun acceptedPackage(app: Context): NshPackage? {
  val config = app.assets.open("nsh/assets/nsh-updater.json").bufferedReader().use { JSONObject(it.readText()) }
  val id = config.getString("id")
  val current = File(app.filesDir, "nsh/$id/updates/current.nshpkg")
  if (!current.isFile) return null
  return NshTrust(File(app.filesDir, "study-trust")).use { trust ->
    val roots = config.getJSONObject("packages").getJSONArray("roots")
    for (i in 0 until roots.length()) check(trust.addRoot(roots.getString(i)))
    val pkg = trust.openPackage(current)
    if (pkg.appId == id && pkg.build > config.getLong("build")) pkg
    else {
      pkg.close()
      null
    }
  }
}

internal data class StudyMetrics(
  val streak: Int, val dailyReviewed: Int, val dailyLearned: Int,
  val queueCleared: Boolean, val celebrate: Boolean,
)

internal fun studyMetrics(value: Any?): StudyMetrics {
  val result = value as Map<*, *>
  fun count(key: String): Int {
    val n = result[key] as Number
    return n.toInt().also { require(it >= 0 && n.toDouble() == it.toDouble()) }
  }
  return StudyMetrics(count("streak"), count("dailyReviewed"), count("dailyLearned"),
    result["queueCleared"] as Boolean, result["celebrate"] as Boolean)
}

// Called only on Study's serial reader thread. Verification and waiting never block the UI.
internal fun calculateStudy(app: Context, input: JSONObject): StudyMetrics {
  fun run(pkg: NshPackage?) = runBlocking {
    withContext(Dispatchers.Main) {
      val answer = CompletableDeferred<StudyMetrics>()
      val view = NshView(app)
      try {
        check(view.setGrantedCapabilities("""{"host":["studyResult"]}"""))
        check(view.setParams(JSONObject().put("study", input)))
        view.setErrorListener { answer.completeExceptionally(IllegalStateException("Study engine failed")) }
        view.handle("studyResult") { data, reply ->
          runCatching { studyMetrics(data) }.fold(answer::complete, answer::completeExceptionally)
          reply.resolve(null)
        }
        // NSH defers engine startup until the first non-empty layout.
        view.layout(0, 0, 8, 8)
        if (pkg == null) check(view.loadAssetBundle("nsh")) else view.runPackage(pkg)
        withTimeout(4000) { answer.await() }
      } finally {
        view.destroy()
      }
    }
  }
  try {
    acceptedPackage(app)?.use { return run(it) }
  } catch (failure: Exception) {
    Reporting.failure("study.package", failure)
  }
  return run(null)
}
