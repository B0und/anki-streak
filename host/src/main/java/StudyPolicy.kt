package com.ankistreak.anime

import android.content.Context
import org.json.JSONObject

internal object StudyPolicy {
  init { System.loadLibrary("streak_native") }
  private external fun evaluate(input: String): String?

  fun progress(activity: JSONObject, prefs: JSONObject) =
    calculate(JSONObject().put("phase", "progress").put("activity", activity).put("prefs", prefs))

  fun calculate(input: JSONObject) =
    JSONObject(checkNotNull(evaluate(input.toString())) { "Invalid study request" })
}

internal fun fallbackStudy(app: Context, eventOnly: Boolean, last: JSONObject?): JSONObject {
  val input = JSONObject(mapOf(
    "phase" to "fallback",
    "eventOnly" to eventOnly,
    "saved" to (app.settings.safeString("last-review-activity") ?: ""),
    "clock" to clockOf(app),
    "excluded" to app.excludedDecks().sorted(),
  )).apply { if (last != null) put("last", last) }
  return runCatching { StudyPolicy.calculate(input) }
    .getOrElse { JSONObject().put("kind", "unavailable") }
}
