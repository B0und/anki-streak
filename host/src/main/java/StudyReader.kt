package com.ankistreak.anime

import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import java.util.Calendar
import org.json.JSONObject
import kotlin.math.roundToInt

internal const val ANKI_PERMISSION = "com.ichi2.anki.permission.READ_WRITE_DATABASE"
private const val PROVIDER = "com.ichi2.anki.flashcards"
private const val DUE_REVIEWS = "is:due -is:suspended -is:buried"
internal const val DUE_REVIEW_EXCLUDED_DECKS = "dueReviewExcludedDecks"
private const val AVERAGE_DAYS = 30
private const val DEFAULT_DAY_ROLLOVER_HOUR = 4
private const val HOUR_MS = 3_600_000L
internal const val HISTORY_COLUMNS = 17
internal const val HISTORY_ROWS = 7
internal const val HISTORY_DAYS = HISTORY_COLUMNS * HISTORY_ROWS

internal data class HistoryKey(val hour: Long, val zone: String, val offset: Int, val changes: Long)
internal data class CompletedDays(val counts: List<Int>, val streak: Int)

internal fun sameHour(clock: JSONObject, now: Long, zone: java.util.TimeZone): Boolean {
  val at = clock.getLong("at")
  val offset = zone.getOffset(now)
  return now >= at && zone.id == clock.getString("zone") &&
    offset == clock.getInt("offset") && (now + offset) / HOUR_MS == (at + offset) / HOUR_MS
}

internal class HistoryCache {
  private var previous: Pair<HistoryKey, CompletedDays>? = null

  fun clear() { previous = null }

  // Restore only completed days. Today's counters and queue always come from a live read.
  fun restore(saved: JSONObject?, now: Long, zone: java.util.TimeZone) {
    if (saved == null || !saved.has("completedStreak")) return
    runCatching {
      val clock = saved.getJSONObject("clock")
      if (!sameHour(clock, now, zone)) return
      val key = HistoryKey((now + zone.getOffset(now)) / HOUR_MS, zone.id, zone.getOffset(now), clock.getLong("changes"))
      val counts = saved.getJSONObject("history").getJSONArray("counts")
      if (counts.length() != HISTORY_DAYS) return
      val days = (HISTORY_DAYS - 2 downTo 0).map { counts.getInt(it) }
      previous = key to CompletedDays(days, saved.getInt("completedStreak"))
    }
  }

  fun read(key: HistoryKey, force: Boolean, count: (Int) -> Int): CompletedDays {
    if (!force) previous?.takeIf { it.first == key }?.let { return it.second }
    val counts = (1 until HISTORY_DAYS).map(count)
    var streak = counts.takeWhile { it > 0 }.size
    if (streak == counts.size) while (count(streak + 1) > 0) streak++
    return CompletedDays(counts, streak).also { previous = key to it }
  }
}

internal inline fun queueCleared(today: Int, due: Int, filtered: Boolean, hasIncludedReview: () -> Boolean) =
  today > 0 && due == 0 && (!filtered || hasIncludedReview())

internal fun includedDeck(deck: String?, original: String?, excluded: Set<String>) =
  deck !in excluded && original !in excluded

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
      val studyDate = Calendar.getInstance()
      val observedAt = studyDate.timeInMillis
      val zone = studyDate.timeZone
      val offset = zone.getOffset(observedAt)
      val zonePrefs = studyZonePreferences(context)
      val changes = zonePrefs.getLong("changes", 0)
      if (studyDate.get(Calendar.HOUR_OF_DAY) < DEFAULT_DAY_ROLLOVER_HOUR) {
        studyDate.add(Calendar.DAY_OF_MONTH, -1)
      }
      val weekday = studyDate.get(Calendar.DAY_OF_WEEK)
      val todayRow = (weekday + HISTORY_ROWS - Calendar.MONDAY) % HISTORY_ROWS
      val excluded = excludedDeckIds()
      val active = if (excluded.isEmpty()) emptySet() else
        readDecks(context).mapNotNull { it["id"] }.toSet().intersect(excluded)
      val key = HistoryKey((observedAt + offset) / HOUR_MS, zone.id, offset, changes)
      val history = cache.read(key, force) { reviewedCards(context, it) }
      val today = reviewedCards(context, 0)
      val dailyReviewed = history.counts.take(AVERAGE_DAYS).average().roundToInt()
      val introduced = countCards(context, "introduced:${AVERAGE_DAYS + 1} -introduced:1")
      val dailyLearned = (introduced.toDouble() / AVERAGE_DAYS).roundToInt()
      val newToday = countCards(context, "introduced:1")
      val dueReviews = countIncluded(context, DUE_REVIEWS, active)
      val cleared = queueCleared(today, dueReviews, active.isNotEmpty()) {
        countIncluded(context, "prop:rated=0", active) > 0
      }
      if (excludedDeckIds() != excluded) return mapOf("kind" to "loading")
      val finished = Calendar.getInstance()
      val finishedOffset = finished.timeZone.getOffset(finished.timeInMillis)
      check(finished.timeZone.id == zone.id && finishedOffset == offset &&
        finished.timeInMillis >= observedAt &&
        (finished.timeInMillis + offset) / HOUR_MS == (observedAt + offset) / HOUR_MS &&
        zonePrefs.getLong("changes", 0) == changes) {
        "Study-day timing changed during the AnkiDroid read"
      }

      mapOf(
        "kind" to "ready",
        "today" to today,
        "queueCleared" to cleared,
        "activeExclusions" to active.toList(),
        "newToday" to newToday,
        "dueReviews" to dueReviews,
        "completedStreak" to history.streak,
        "streak" to studyStreak(history.streak, today),
        "clock" to mapOf(
          "at" to observedAt, "zone" to zone.id, "offset" to offset,
          "changes" to changes
        ),
        "history" to mapOf("counts" to (history.counts.asReversed() + today), "todayRow" to todayRow),
        "dailyReviewed" to dailyReviewed,
        "dailyLearned" to dailyLearned
      )
    } catch (_: SecurityException) {
      mapOf("kind" to "permission")
    } catch (_: IllegalArgumentException) {
      mapOf("kind" to "unsupported")
    }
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
        if (includedDeck(it.getString(0), it.getString(1), excluded)) count++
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

internal fun studyStreak(completed: Int, today: Int) = completed + if (today > 0) 1 else 0

internal fun unavailableActivity(saved: JSONObject?): JSONObject {
  val data = JSONObject().put("kind", "unavailable")
  if (saved != null && saved.has("completedStreak") && saved.has("today")) {
    data.put("streak", studyStreak(saved.optInt("completedStreak"), saved.optInt("today")))
  }
  return data
}
