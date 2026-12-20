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

// The reader proposes bounded inputs; Effect study rules decide whether a cached proposal is trusted.
internal class HistoryCache {
  private var previous: Pair<Map<String, Any?>, List<Int>>? = null

  fun clear() { previous = null }

  fun proposal(force: Boolean, saved: String?): Map<String, Any?>? {
    if (force) return null
    previous?.let { (clock, days) -> return mapOf("source" to "memo", "clock" to clock, "days" to days) }
    return saved?.let { mapOf("source" to "saved", "saved" to it) }
  }

  fun remember(clock: Map<String, Any?>, days: List<Int>) { previous = clock to days }
}

class StudyReader(private val context: Context) {
  private val cardsUri = Uri.parse("content://$PROVIDER/cards")
  private val decksUri = Uri.parse("content://$PROVIDER/decks")
  private val widgetPreferences get() = WidgetTheme.preferences(context)

  internal fun readActivity(context: Context, cache: HistoryCache, force: Boolean): Map<String, Any?> {
    if (context.packageManager.resolveContentProvider(PROVIDER, 0) == null) {
      return mapOf("kind" to "missing")
    }
    if (context.checkSelfPermission(ANKI_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
      return mapOf("kind" to "permission")
    }

    return try {
      val saved = context.settings.getString("last-review-activity", null)
      var rereadLive = false
      var answer: Map<String, Any?>? = null
      while (answer == null) {
        val observed = Calendar.getInstance()
        val observedAt = observed.timeInMillis
        val zone = observed.timeZone
        val offset = zone.getOffset(observedAt)
        val changes = studyZonePreferences(context).getLong("changes", 0)
        val clock = Clock(observedAt, zone.id, offset, changes)
        val excluded = excludedDeckIds()
        val decks = if (excluded.isEmpty()) emptyList() else readDecks(context)
        val active = decks.mapNotNull { it["id"] }.toSet().intersect(excluded)
        val proposed = if (rereadLive) liveProposal(context)
          else cache.proposal(force, saved) ?: liveProposal(context)

        val today = reviewedCards(context, 0)
        val introduced = countCards(context, "introduced:${AVERAGE_DAYS + 1} -introduced:1")
        val newToday = countCards(context, "introduced:1")
        val dueReviews = countIncluded(context, DUE_REVIEWS, active)
        val includedToday = if (active.isNotEmpty() && today > 0 && dueReviews == 0) countIncluded(context, RATED_TODAY, active) else null

        val settings = context.settings
        val milestone = settings.getString("milestone", "firstReview")!!
        val target = targetFor(settings, milestone)
        val finished = Calendar.getInstance()
        val finishedZone = finished.timeZone
        val finishedClock = Clock(finished.timeInMillis, finishedZone.id,
          finishedZone.getOffset(finished.timeInMillis), studyZonePreferences(context).getLong("changes", 0))
        val finishedMilestone = settings.getString("milestone", "firstReview")!!
        @Suppress("DEPRECATION")
        val packageInfo = context.packageManager.getPackageInfo(context.packageName, 0)
        val observedCounts = buildMap<String, Any?> {
          put("today", today)
          put("newToday", newToday)
          put("introduced", introduced)
          put("dueReviews", dueReviews)
          if (includedToday != null) put("includedToday", includedToday)
        }
        val input = mapOf(
          "phase" to "read",
          "force" to force,
          "clock" to clock.map,
          "finished" to mapOf(
            "clock" to finishedClock.map,
            "excluded" to excludedDeckIds().toList(),
            "milestone" to finishedMilestone,
            "target" to (targetFor(settings, finishedMilestone) ?: 0),
          ),
          "prefs" to mapOf(
            "milestone" to milestone,
            "target" to (target ?: 0),
            "animate" to (settings.getString("animate", null) != "off"),
            "notifications" to (settings.getString("notifications", null) == "on"),
            "onboarding" to (settings.getString("onboarding", null) ?: ""),
            "firstInstall" to packageInfo.firstInstallTime,
            "lastUpdate" to packageInfo.lastUpdateTime,
            "lastCelebrationDay" to (settings.getString("lastCelebrationDay", null) ?: ""),
            "lastNotificationDay" to (settings.getString("lastNotificationDay", null) ?: ""),
          ),
          "decks" to mapOf(
            "excluded" to excluded.toList(),
            "known" to decks.mapNotNull { it["id"] },
          ),
          "observed" to observedCounts,
          "proposed" to proposed,
        )
        val result = calculateStudy(context, JSONObject(input))
        val plan = result["plan"] as? Map<*, *>
        if (!rereadLive && result["kind"] == "loading" && plan?.get("reread") == "liveHistory") {
          rereadLive = true
          continue
        }
        if (result["kind"] == "ready") {
          val policy = result["policy"] as Map<*, *>
          val days = (policy["historyDays"] as? List<*>)?.map { (it as Number).toInt() }
            ?: error("Study policy omitted history days")
          cache.remember(clock.map, days)
        }
        answer = result
      }
      answer ?: error("Study read produced no result")
    } catch (_: SecurityException) {
      mapOf("kind" to "permission")
    } catch (_: IllegalArgumentException) {
      mapOf("kind" to "unsupported")
    }
  }

  private fun targetFor(settings: android.content.SharedPreferences, milestone: String): Int? =
    settings.getString(milestone, null)?.toIntOrNull()?.coerceAtLeast(1)

  private fun liveProposal(context: Context): Map<String, Any?> {
    val days = (1 until HISTORY_DAYS).mapTo(mutableListOf()) { reviewedCards(context, it) }
    if (0 !in days) {
      do {
        days.add(reviewedCards(context, days.size + 1))
      } while (days.last() > 0)
    }
    return mapOf("source" to "live", "days" to days)
  }

  private fun reviewedCards(context: Context, daysAgo: Int): Int =
    countCards(context, "prop:rated=${-daysAgo}")

  private fun excludedDeckIds(): Set<String> =
    widgetPreferences.getStringSet(DUE_REVIEW_EXCLUDED_DECKS, null) ?: emptySet()

  fun readDecks(context: Context): List<Map<String, String>> {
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

  private fun countIncluded(context: Context, search: String, excluded: Set<String>): Int {
    if (excluded.isEmpty()) return countCards(context, search)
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

  private fun countCards(context: Context, search: String): Int {
    // The provider passes its selection through to Anki's browser search.
    return context.contentResolver.query(cardsUri, arrayOf("_id"), search, null, null)
      ?.use { it.count }
      ?: error("AnkiDroid did not return a card cursor")
  }
}
