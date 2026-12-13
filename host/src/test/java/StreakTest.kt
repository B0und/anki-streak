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

  @Test fun discardOldRender() {
    val publication = Publication()
    val old = publication.begin()
    publication.invalidate()
    val sent = mutableListOf<String>()
    publication.submit(old) { sent.add("old") }
    publication.submit(publication.begin()) { sent.add("current") }
    assertEquals(listOf("current"), sent)
  }
  private fun sample(hour: Int, streak: Int, offset: Int = 0) = JSONObject()
    .put("streak", streak).put("today", 1)
    .put("clock", JSONObject().put("at", hour * 3600000L).put("offset", offset * 3600000L)
      .put("changes",0).put("changedAt",0))

  @Test fun normalDay() {
    val now = sample(124, 9)
    reconcileStreak(sample(100, 8), now)
    assertEquals(9, now.getInt("streak"))
    assertFalse(now.has("travel"))
  }

  @Test fun uncertainTravelPreservesCreditUntilGap() {
    val now = sample(104, 1, 5)
    reconcileStreak(sample(100, 8), now)
    assertEquals(8, now.getInt("streak"))
    assertTrue(now.getBoolean("streakPending"))
    val later = sample(200, 1, 5)
    reconcileStreak(now, later)
    assertFalse(later.has("streakPending"))
    assertEquals(1, later.getInt("streak"))
  }
}
