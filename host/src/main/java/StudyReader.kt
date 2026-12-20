package com.ankistreak.anime

import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import java.util.Calendar
import org.json.JSONObject

internal const val ANKI_PERMISSION = "com.ichi2.anki.permission.READ_WRITE_DATABASE"
private const val PROVIDER = "com.ichi2.anki.flashcards"
internal const val DUE_REVIEW_EXCLUDED_DECKS = "dueReviewExcludedDecks"

internal data class Clock(val at: Long, val zone: String, val offset: Int, val changes: Long) {
  val map: Map<String, Any?> get() = mapOf("at" to at, "zone" to zone, "offset" to offset, "changes" to changes)
}

private fun clockOf(context: Context): Clock {
  val calendar = Calendar.getInstance()
  val at = calendar.timeInMillis
  val zone = calendar.timeZone
  return Clock(at, zone.id, zone.getOffset(at), studyZonePreferences(context).getLong("changes", 0))
}

// The reader proposes bounded inputs; Effect study rules decide whether a cached proposal is trusted.
internal class HistoryCache {
  private var previous: Pair<Map<String, Any?>, List<Int>>? = null

  fun clear() { previous = null }

  fun memo(): Map<String, Any?>? =
    previous?.let { (clock, days) -> mapOf("source" to "memo", "clock" to clock, "days" to days) }

  fun remember(clock: Map<String, Any?>, days: List<Int>) { previous = clock to days }
}

class StudyReader(private val context: Context) {
  private val cardsUri = Uri.parse("content://$PROVIDER/cards")
  private val decksUri = Uri.parse("content://$PROVIDER/decks")
  private val widgetPreferences get() = WidgetTheme.preferences(context)

  internal fun readActivity(cache: HistoryCache, force: Boolean): Map<String, Any?> {
    if (context.packageManager.resolveContentProvider(PROVIDER, 0) == null) {
      return mapOf("kind" to "missing")
    }
    if (context.checkSelfPermission(ANKI_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
      return mapOf("kind" to "permission")
    }

    return try {
      val settings = context.settings
      val clock = clockOf(context)
      val milestone = settings.getString("milestone", "firstReview")!!
      val target = targetFor(settings, milestone)
      val excluded = excludedDeckIds()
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

      fun evaluate(history: Map<String, Any?>): Map<String, Any?> {
        val finishedMilestone = settings.getString("milestone", "firstReview")!!
        return calculateStudy(context, JSONObject(mapOf(
          "phase" to "read", "force" to force, "clock" to clock.map,
          "finished" to mapOf(
            "clock" to clockOf(context).map,
            "excluded" to excludedDeckIds().toList(),
            "milestone" to finishedMilestone,
            "target" to targetFor(settings, finishedMilestone),
          ),
          "prefs" to mapOf(
            "milestone" to milestone, "target" to target,
            "animate" to (settings.getString("animate", null) != "off"),
            "notifications" to (settings.getString("notifications", null) == "on"),
            "lastCelebrationDay" to (settings.getString("lastCelebrationDay", null) ?: ""),
            "lastNotificationDay" to (settings.getString("lastNotificationDay", null) ?: ""),
          ),
          "decks" to mapOf("excluded" to excluded.toList(), "known" to known),
          "observed" to counts,
          "proposed" to history,
        )))
      }

      // Normally one policy call. When it rejects history, refill only those cursors.
      val cached = if (force) null else {
        cache.memo() ?: settings.getString("last-review-activity", null)
          ?.let { mapOf("source" to "saved", "saved" to it) }
      }
      val proposal = cached?.let(::evaluate)
      val plan = proposal?.get("plan") as? Map<*, *>
      val result = if (proposal == null || plan?.get("reread") == "liveHistory")
        evaluate(liveProposal()) else proposal
      if (result["kind"] == "ready") {
        val policy = result["policy"] as Map<*, *>
        val days = (policy["historyDays"] as List<*>).map { (it as Number).toInt() }
        cache.remember(clock.map, days)
      }
      result
    } catch (_: SecurityException) {
      mapOf("kind" to "permission")
    } catch (_: IllegalArgumentException) {
      mapOf("kind" to "unsupported")
    }
  }

  private fun targetFor(settings: android.content.SharedPreferences, milestone: String): Int =
    settings.getString(milestone, null)?.toIntOrNull()?.coerceAtLeast(1) ?: 0

  private fun liveProposal(): Map<String, Any?> {
    val days = (1..HISTORY_READ_DAYS).mapTo(mutableListOf()) { reviewedCards(it) }
    if (0 !in days) {
      do {
        days.add(reviewedCards(days.size + 1))
      } while (days.last() > 0)
    }
    return mapOf("source" to "live", "days" to days)
  }

  private fun reviewedCards(daysAgo: Int): Int =
    countCards(RATED_DAYS_AGO_PREFIX + daysAgo)

  private fun excludedDeckIds(): Set<String> =
    widgetPreferences.getStringSet(DUE_REVIEW_EXCLUDED_DECKS, null) ?: emptySet()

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

  private fun countIncluded(search: String, excluded: Set<String>): Int {
    if (excluded.isEmpty()) return countCards(search)
    val cursor = context.contentResolver.query(
      cardsUri, arrayOf("deck_id", "original_deck_id"), search, null, null
    ) ?: error("AnkiDroid did not return a card cursor")
    return cursor.use {
      var count = 0
      while (it.moveToNext()) {
        if (it.getString(0) !in excluded && it.getString(1) !in excluded) count++
      }
      count
    }
  }

  private fun countCards(search: String): Int {
    // The provider passes its selection through to Anki's browser search.
    return context.contentResolver.query(cardsUri, arrayOf("_id"), search, null, null)
      ?.use { it.count }
      ?: error("AnkiDroid did not return a card cursor")
  }
}
