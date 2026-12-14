package com.ankistreak.anime

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class StreakTest {
  @Test fun orderAndroidReleasesBySeriesThenIteration() {
    assertTrue(compareRelease("1.7.0-beta.1", "1.6.0-beta.99") > 0)
    assertTrue(compareRelease("1.7.0-beta.10", "1.7.0-beta.9") > 0)
    assertTrue(compareRelease("1.6.0-beta.99", "1.7.0-beta.1") < 0)
    assertNull(releaseOrder("1.7.0-beta.x"))
    assertNull(releaseOrder("1.7.0-beta.0"))
  }

  @Test fun completedHistoryIsBoundedAndRefreshable() {
    val cache = HistoryCache()
    val key = HistoryKey(50, "UTC", 0, 0)
    var calls = 0
    fun count(day: Int): Int { calls++; return if (day <= 130) 2 else 0 }
    val complete = cache.read(key, false, ::count)
    assertEquals(130, complete.streak)
    assertEquals(118, complete.counts.size)
    assertEquals(131, calls)
    assertSame(complete, cache.read(key, false, ::count))
    assertEquals(131, calls)
    assertEquals(0, cache.read(key, true) { 0 }.streak)
    assertEquals(130, cache.read(key.copy(hour = 51), false, ::count).streak)
    assertEquals(0, cache.read(key.copy(hour = 51, changes = 1), false) { 0 }.streak)
    cache.clear()
    assertEquals(130, cache.read(key.copy(hour = 51, changes = 1), false, ::count).streak)
  }

  @Test fun coldStartRestoresOnlyCompletedDaysWithinTheHour() {
    val hour = 3600000L
    val zone = java.util.TimeZone.getTimeZone("UTC")
    val saved = sample(3, 131).put("completedStreak", 130)
      .put("history", JSONObject().put("counts", org.json.JSONArray((1..119).toList())))
    val key = HistoryKey(3, "UTC", 0, 0)
    val clock = saved.getJSONObject("clock").put("zone", "UTC")
    val cache = HistoryCache()
    cache.restore(saved, 4 * hour - 1, zone)
    val days = cache.read(key, false) { error("unexpected provider read") }
    assertEquals(130, days.streak)
    assertEquals(118, days.counts.first())
    assertEquals(1, days.counts.last())
    assertFalse(sameHour(clock, 4 * hour, zone))
    assertFalse(sameHour(clock, 3 * hour - 1, zone))
    assertFalse(sameHour(clock, 3 * hour, java.util.TimeZone.getTimeZone("GMT")))
    assertEquals(0, cache.read(key.copy(hour = 4), false) { 0 }.streak)
  }

  @Test fun onlyIncludedReviewsCanClearAFilteredQueue() {
    val excluded = setOf("7")
    assertFalse(includedDeck("7","0",excluded))
    assertFalse(includedDeck("42","7",excluded))
    assertTrue(includedDeck("8","0",excluded))
    assertFalse(queueCleared(1, 0, true) { false })
    assertTrue(queueCleared(1, 0, true) { true })
    assertTrue(queueCleared(1, 0, false) { error("unnecessary query") })
    assertFalse(queueCleared(0, 0, true) { true })
    assertFalse(queueCleared(3, 1, true) { true })
  }

  @Test fun channelPolicyAlsoBoundsTheApkCache() {
    assertTrue(canOffer("1.8.0", "1.7.0"))
    assertTrue(canOffer("1.8.0", "1.7.0-beta.11"))
    assertFalse(canOffer("1.7.0-beta.11", "1.8.0"))
    assertFalse(canOffer("1.8.0", "1.8.0"))
    assertTrue(canOffer("1.8.0-beta.1", "1.8.0"))
    assertTrue(canOffer("1.8.0", "1.8.0-beta.1"))
    val installed = "1.7.0-beta.10"
    assertTrue(canOffer("1.7.0", installed))
    assertTrue(canOffer("1.8.0-beta.1", installed))
    assertFalse(canOffer("1.7.0-beta.9", installed))
    assertFalse(canOffer("1.6.0", installed))
    val dir = kotlin.io.path.createTempDirectory().toFile()
    try {
      val keep = listOf("v1.7.0.apk","v1.8.0-beta.1.apk","notes.txt")
      (keep + listOf("v1.7.0-beta.10.apk","v1.7.0-beta.11.apk","v1.6.0.apk","update-1.apk"))
        .forEach { dir.resolve(it).createNewFile() }
      repeat(2) { pruneUpdates(dir, installed) }
      assertEquals(keep.toSet(), dir.list()!!.toSet())
    } finally { dir.deleteRecursively() }
  }

  @Test fun discardOldRender() {
    val publication = Publication()
    val old = publication.begin()
    publication.invalidate()
    val sent = mutableListOf<String>()
    publication.submit(old) { sent.add("old") }
    publication.submit(publication.begin()) { sent.add("current") }
    assertEquals(listOf("current"), sent)
  }

  @Test fun coldAndExpiredResizesReadStudyDataBeforePublishing() {
    assertTrue(redrawNeedsRead("loading"))
    assertTrue(redrawNeedsRead("unavailable"))
    assertFalse(redrawNeedsRead("ready"))
    assertFalse(redrawNeedsRead("permission"))
    val publication = Publication()
    val before = publication.begin()
    val resized = publication.invalidate()
    assertFalse(publication.isCurrent(before))
    val latest = publication.invalidate()
    val delivered = mutableListOf<String>()
    for (ticket in listOf(before, resized, latest)) {
      publication.submit(ticket) { delivered.add("compact") }
      publication.submit(ticket) { delivered.add("tall") }
    }
    assertEquals(listOf("compact", "tall"), delivered)
  }
  private fun sample(hour: Int, streak: Int, offset: Int = 0) = JSONObject()
    .put("streak", streak).put("today", 1)
    .put("clock", JSONObject().put("at", hour * 3600000L).put("offset", offset * 3600000L)
      .put("changes",0).put("changedAt",0))

  @Test fun consecutiveStudyDaysSurviveClockChangesAndRestart() {
    var cache = HistoryCache()
    for (day in 0..365) {
      val key = when (day) {
        0 -> HistoryKey(100, "Europe/Berlin", 3600000, 0)
        1 -> HistoryKey(125, "Europe/Berlin", 7200000, 0)
        2 -> HistoryKey(156, "Asia/Tokyo", 32400000, 1)
        else -> HistoryKey(150L + (day - 3) * 24, "Asia/Tokyo", 32400000, 1)
      }
      if (day == 4) cache = HistoryCache()
      val days = cache.read(key, false) { if (it <= 6 + day) 1 else 0 }
      assertEquals(6 + day, studyStreak(days.streak, 0))
      assertEquals(7 + day, studyStreak(days.streak, 150))
    }
    val gap = cache.read(HistoryKey(9000, "UTC", 0, 2), false) { if (it == 1) 0 else 5 }
    assertEquals(0, studyStreak(gap.streak, 0))
    assertEquals(1, studyStreak(gap.streak, 1))
  }

  @Test fun failedReadKeepsOnlyTheLastHistoryBasedCount() {
    val old = sample(10, 7).put("completedStreak", 14).put("streakPending", true)
    val failed = unavailableActivity(old)
    assertEquals("unavailable", failed.getString("kind"))
    assertEquals(15, failed.getInt("streak"))
    assertEquals(2, failed.length())
    assertFalse(unavailableActivity(null).has("streak"))
  }
}
