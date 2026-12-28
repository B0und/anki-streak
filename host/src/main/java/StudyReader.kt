package com.ankistreak.anime

import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import java.util.Calendar
import org.json.JSONObject

internal const val ANKI_PERMISSION = "com.ichi2.anki.permission.READ_WRITE_DATABASE"
private const val PROVIDER = "com.ichi2.anki.flashcards"

internal fun clockOf(context: Context): Map<String, Any?> {
  val calendar = Calendar.getInstance()
  val at = calendar.timeInMillis
  val zone = calendar.timeZone
  return mapOf(
    "at" to at, "zone" to zone.id, "offset" to zone.getOffset(at),
    "changes" to zoneChanges(context),
  )
}

class StudyReader(private val context: Context) {
  private val cardsUri = Uri.parse("content://$PROVIDER/cards")
  private val decksUri = Uri.parse("content://$PROVIDER/decks")

  internal fun readActivity(force: Boolean): JSONObject {
    if (context.packageManager.resolveContentProvider(PROVIDER, 0) == null) return JSONObject().put("kind", "missing")
    if (context.checkSelfPermission(ANKI_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
      return JSONObject().put("kind", "permission")
    }

    return try {
      val settings = context.settings
      val clock = clockOf(context)
      val excluded = context.excludedDecks()
      val started = snapshot(clock, excluded, settings)
      val known = if (excluded.isEmpty()) emptyList() else readDecks().mapNotNull { it["id"] }
      val active = known.toSet().intersect(excluded)
      val today = countCards(RATED_TODAY)
      val due = countIncluded(DUE_REVIEWS, active)
      val counts = buildMap {
        put("today", today)
        put("newToday", countCards(NEW_TODAY_SEARCH))
        put("introduced", countCards(INTRODUCED_SEARCH))
        put("dueReviews", due)
        if (active.isNotEmpty() && today > 0 && due == 0) {
          put("includedToday", countIncluded(RATED_TODAY, active))
        }
      }

      val saved = if (force) null else settings.safeString("last-review-activity")

      fun evaluate(history: Map<String, Any?>) = StudyPolicy.calculate(JSONObject(mapOf(
        "phase" to "refresh",
        "force" to force,
        "started" to started,
        "finished" to snapshot(clockOf(context), context.excludedDecks(), settings),
        "knownDecks" to known,
        "observed" to counts,
        "history" to history,
      )))

      // Normally one policy call. When it rejects saved history, refill only the history cursors.
      val proposal = evaluate(if (saved == null) mapOf("live" to liveDays()) else mapOf("saved" to saved))
      val plan = proposal.optJSONObject("plan")
      if (plan?.optString("reread") == "liveHistory") evaluate(mapOf("live" to liveDays())) else proposal
    } catch (_: SecurityException) {
      JSONObject().put("kind", "permission")
    } catch (_: IllegalArgumentException) {
      JSONObject().put("kind", "unsupported")
    }
  }

  private fun snapshot(
    clock: Map<String, Any?>, excluded: Set<String>, settings: android.content.SharedPreferences
  ) = mapOf(
    "clock" to clock,
    "prefs" to STUDY_PREFERENCE_KEYS.mapNotNull { key -> settings.safeString(key)?.let { key to it } }.toMap(),
    "excluded" to excluded.toList(),
  )

  private fun liveDays(): List<Int> {
    val days = (1..HISTORY_READ_DAYS).mapTo(mutableListOf()) { countCards(RATED_DAYS_AGO_PREFIX + it) }
    while (0 !in days) days.add(countCards(RATED_DAYS_AGO_PREFIX + (days.size + 1)))
    return days
  }

  fun readDecks(): List<Map<String, String>> {
    val cursor = context.contentResolver.query(decksUri, arrayOf("deck_id", "deck_name"), null, null, null)
      ?: error("AnkiDroid did not return a deck cursor")
    return cursor.use {
      buildList {
        while (it.moveToNext()) {
          add(mapOf("id" to it.getString(0), "name" to it.getString(1)))
        }
      }
    }
  }

  private fun cardCursor(search: String, columns: Array<String>) =
    context.contentResolver.query(cardsUri, columns, search, null, null)
      ?: error("AnkiDroid did not return a card cursor")

  private fun countIncluded(search: String, excluded: Set<String>): Int {
    if (excluded.isEmpty()) return countCards(search)
    return cardCursor(search, arrayOf("deck_id", "original_deck_id")).use {
      var count = 0
      while (it.moveToNext()) {
        if (it.getString(0) !in excluded && it.getString(1) !in excluded) count++
      }
      count
    }
  }

  private fun countCards(search: String): Int {
    // The provider passes its selection through to Anki's browser search.
    return cardCursor(search, arrayOf("_id")).use { it.count }
  }
}
