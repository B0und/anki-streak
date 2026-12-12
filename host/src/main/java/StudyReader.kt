package com.ankistreak.anime

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.util.Log
import java.util.Calendar
import kotlin.math.roundToInt

private const val ANKI_PACKAGE = "com.ichi2.anki"
internal const val ANKI_PERMISSION = "com.ichi2.anki.permission.READ_WRITE_DATABASE"
private const val PROVIDER = "com.ichi2.anki.flashcards"
private val CARDS_URI = Uri.parse("content://$PROVIDER/cards")
private val DECKS_URI = Uri.parse("content://$PROVIDER/decks")
private const val DUE_REVIEWS = "is:due -is:suspended -is:buried"
private const val DUE_REVIEW_EXCLUDED_DECKS = "dueReviewExcludedDecks"
private const val AVERAGE_DAYS = 30
private const val DEFAULT_DAY_ROLLOVER_HOUR = 4
private const val HOUR_MS = 3_600_000L
internal const val HISTORY_COLUMNS = 17
internal const val HISTORY_ROWS = 7
internal const val HISTORY_DAYS = HISTORY_COLUMNS * HISTORY_ROWS

class StudyReader(private val context: Context) {
  private val widgetPreferences get() = WidgetTheme.preferences(context)
  fun readActivity(context: Context): Map<String, Any?> {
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
      val changedAt = zonePrefs.getLong("changedAt", 0)
      if (studyDate.get(Calendar.HOUR_OF_DAY) < DEFAULT_DAY_ROLLOVER_HOUR) {
        studyDate.add(Calendar.DAY_OF_MONTH, -1)
      }
      val weekday = studyDate.get(Calendar.DAY_OF_WEEK)
      val todayRow = (weekday + HISTORY_ROWS - Calendar.MONDAY) % HISTORY_ROWS
      val recent = (0 until HISTORY_DAYS).map { daysAgo -> reviewedCards(context, daysAgo) }
      var day = if (recent.first() > 0) 0 else 1
      val start = day

      while (recent.getOrElse(day) { reviewedCards(context, day) } > 0) {
        day++
      }

      val dailyReviewed = recent.drop(1).take(AVERAGE_DAYS).average().roundToInt()
      val introduced = countCards(context, "introduced:${AVERAGE_DAYS + 1} -introduced:1")
      val dailyLearned = (introduced.toDouble() / AVERAGE_DAYS).roundToInt()
      val newToday = countCards(context, "introduced:1")
      val dueReviews = countDueReviews(context, excludedDeckIds())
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
        "today" to recent.first(),
        "newToday" to newToday,
        "dueReviews" to dueReviews,
        "streak" to day - start,
        "clock" to mapOf(
          "at" to observedAt, "zone" to zone.id, "offset" to offset,
          "changes" to changes, "changedAt" to changedAt
        ),
        "history" to mapOf("counts" to recent.reversed(), "todayRow" to todayRow),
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
    val cursor = context.contentResolver.query(DECKS_URI, arrayOf("deck_id", "deck_name"), null, null, null)
      ?: error("AnkiDroid did not return a deck cursor")
    return cursor.use {
      buildList {
        while (it.moveToNext()) {
          add(mapOf("id" to it.getString(0), "name" to it.getString(1)))
        }
      }
    }
  }

  private fun countDueReviews(context: Context, excluded: Set<String>): Int {
    if (excluded.isEmpty()) return countCards(context, DUE_REVIEWS)
    val cursor = context.contentResolver.query(
      CARDS_URI, arrayOf("deck_id", "original_deck_id"), DUE_REVIEWS, null, null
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
    return context.contentResolver.query(CARDS_URI, arrayOf("_id"), search, null, null)
      ?.use { it.count }
      ?: error("AnkiDroid did not return a card cursor")
  }
}
