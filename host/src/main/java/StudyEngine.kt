package com.ankistreak.anime

import android.content.Context
import com.longbridge.nsh.NshPackage
import com.longbridge.nsh.NshTrust
import java.io.File
import org.json.JSONObject

private const val STUDY_TIMEOUT_MS = 4000L

private fun resultMap(value: Any?): Map<String, Any?> =
  (value as? Map<*, *> ?: error("Study result must be an object")).entries.associate { (key, item) ->
    (key as? String ?: error("Study result keys must be strings")) to item
  }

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

internal fun calculateStudy(app: Context, input: JSONObject): Map<String, Any?> {
  fun run(pkg: NshPackage?) =
    runPolicy(app, "study", "studyResult", input, STUDY_TIMEOUT_MS, pkg, ::resultMap)
  try {
    acceptedPackage(app)?.use { return run(it) }
  } catch (failure: Exception) {
    Reporting.failure("study.package", failure)
  }
  return run(null)
}

// Provider failures fall back through the policy so streak retention and recovery stay in Effect.
internal fun fallbackStudy(app: Context, eventOnly: Boolean, last: JSONObject?): JSONObject {
  val input = JSONObject(mapOf(
    "phase" to "fallback",
    "eventOnly" to eventOnly,
    "saved" to (app.settings.safeString("last-review-activity") ?: ""),
    "clock" to clockOf(app),
    "excluded" to app.excludedDecks().sorted(),
  )).apply { if (last != null) put("last", last) }
  return runCatching { JSONObject(calculateStudy(app, input)) }
    .getOrElse { JSONObject().put("kind", "unavailable") }
}
