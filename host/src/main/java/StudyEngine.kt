package com.ankistreak.anime

import android.content.Context
import com.longbridge.nsh.NshPackage
import com.longbridge.nsh.NshTrust
import java.io.File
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

private fun studySnapshot(value: Any?): Map<String, Any?> {
  val data = (value as Map<*, *>).mapKeys { it.key as String }
  when (data["kind"]) {
    "ready" -> {
      require(data["celebrate"] is Boolean && data["queueCleared"] is Boolean)
      require(data["clock"] is Map<*, *> && data["rewardDay"] is String)
      val history = data["history"] as Map<*, *>
      require((history["counts"] as List<*>).size == HISTORY_DAYS)
      require((history["todayRow"] as Number).toInt() in 0..6)
      for (key in listOf("today", "newToday", "dueReviews", "streak", "dailyReviewed", "dailyLearned")) {
        val n = data[key] as Number
        require(n.toInt() >= 0 && n.toDouble() == n.toInt().toDouble())
      }
      val policy = data["policy"] as Map<*, *>
      require(policy["onboard"] is Boolean && policy["snapshot"] is String)
      require(policy["expiresAt"] is Number)
      val days = policy["historyDays"] as List<*>
      require(days.isNotEmpty() && days.all { it is Number && it.toInt() >= 0 })
      val reward = policy["reward"]
      require(reward == null || reward is Map<*, *>)
    }
    "loading" -> {
      val plan = data["plan"] as Map<*, *>
      require(plan["reread"] == "fresh" || plan["reread"] == "liveHistory")
    }
    "unavailable" -> {
      val streak = data["streak"]
      require(streak == null || (streak is Number && streak.toInt() >= 0))
    }
    else -> error("Unexpected study result kind")
  }
  return data
}

// Called only on Study's serial reader thread. Verification and waiting never block the UI.
internal fun calculateStudy(app: Context, input: JSONObject): Map<String, Any?> {
  fun run(pkg: NshPackage?) = runPolicy(app, "study", "studyResult", input, 4000, pkg, ::studySnapshot)
  try {
    acceptedPackage(app)?.use { return run(it) }
  } catch (failure: Exception) {
    Reporting.failure("study.package", failure)
  }
  return run(null)
}

// Provider failures fall back through the policy so streak retention stays in Effect.
internal fun unavailableStudy(app: Context): JSONObject {
  val zone = java.util.TimeZone.getDefault()
  val now = System.currentTimeMillis()
  val input = JSONObject(mapOf(
    "phase" to "fallback",
    "saved" to (app.settings.getString("last-review-activity", null) ?: ""),
    "clock" to mapOf(
      "at" to now, "zone" to zone.id, "offset" to zone.getOffset(now),
      "changes" to studyZonePreferences(app).getLong("changes", 0),
    ),
  ))
  return runCatching { JSONObject(calculateStudy(app, input)) }
    .getOrElse { JSONObject().put("kind", "unavailable") }
}
