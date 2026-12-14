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
    assertEquals(131, complete.size)
    assertEquals(0, complete.last())
    assertEquals(131, calls)
    assertSame(complete, cache.read(key, false, ::count))
    assertEquals(131, calls)
    assertEquals(0, cache.read(key, true) { 0 }.indexOf(0))
    assertEquals(130, cache.read(key.copy(hour = 51), false, ::count).indexOf(0))
    assertEquals(0, cache.read(key.copy(hour = 51, changes = 1), false) { 0 }.indexOf(0))
    cache.clear()
    assertEquals(130, cache.read(key.copy(hour = 51, changes = 1), false, ::count).indexOf(0))
  }

  @Test fun coldStartRestoresOnlyCompletedDaysWithinTheHour() {
    val hour = 3600000L
    val zone = java.util.TimeZone.getTimeZone("UTC")
    val saved = sample(3, 131)
      .put("history", JSONObject().put("counts", org.json.JSONArray((0..118).toList())))
    val key = HistoryKey(3, "UTC", 0, 0)
    val clock = saved.getJSONObject("clock").put("zone", "UTC")
    val cache = HistoryCache()
    cache.restore(saved, 4 * hour - 1, zone)
    val days = cache.read(key, false) { error("unexpected provider read") }
    assertEquals(117, days.indexOf(0))
    assertEquals(117, days.first())
    assertEquals(0, days.last())
    assertFalse(sameHour(clock, 4 * hour, zone))
    assertFalse(sameHour(clock, 3 * hour - 1, zone))
    assertFalse(sameHour(clock, 3 * hour, java.util.TimeZone.getTimeZone("GMT")))
    assertEquals(0, cache.read(key.copy(hour = 4), false) { 0 }.indexOf(0))
  }

  @Test fun restoreLongStreakInputsWithoutReusingAnOldCalculatedValue() {
    val cache = HistoryCache()
    val key = HistoryKey(3, "UTC", 0, 0)
    val raw = cache.read(key, false) { if (it <= 365) 2 else 0 }
    val data = sample(3, 10).put("history", JSONObject().put("counts", org.json.JSONArray(List(119) { 2 })))
    data.getJSONObject("clock").put("zone", "UTC")
    val saved = JSONObject(cache.snapshot(data))
    cache.clear()
    cache.restore(saved, 3 * 3600000L, java.util.TimeZone.getTimeZone("UTC"))
    assertEquals(raw, cache.read(key, false) { error("unexpected provider read") })
    cache.clear()
    cache.restore(data, 3 * 3600000L, java.util.TimeZone.getTimeZone("UTC"))
    assertEquals(0, cache.read(key, false) { 0 }.first())
  }

  @Test fun bothDeckIdsApplyToFilteredReviews() {
    val excluded = setOf("7")
    assertFalse(includedDeck("7","0",excluded))
    assertFalse(includedDeck("42","7",excluded))
    assertTrue(includedDeck("8","0",excluded))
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
      assertEquals(6 + day, days.indexOf(0))
    }
  }

  @Test fun failedReadKeepsOnlyTheLastAcceptedCount() {
    val old = sample(10, 7)
    val failed = unavailableActivity(old)
    assertEquals("unavailable", failed.getString("kind"))
    assertEquals(7, failed.getInt("streak"))
    assertEquals(2, failed.length())
    assertFalse(unavailableActivity(old.put("streakPending", true)).has("streak"))
    assertFalse(unavailableActivity(null).has("streak"))
  }

  @Test fun invalidWorkerResultsAreRejected() {
    val valid = mapOf("streak" to 7.0, "dailyReviewed" to 14, "dailyLearned" to 0,
      "queueCleared" to true, "celebrate" to false)
    assertEquals(7, studyMetrics(valid).streak)
    for (bad in listOf(-1, 0.1, "7", null, Double.NaN)) {
      assertTrue(runCatching { studyMetrics(valid + ("streak" to bad)) }.isFailure)
    }
  }
}
