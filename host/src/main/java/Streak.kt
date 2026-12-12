package com.ankistreak.anime

import org.json.JSONObject

private const val HOUR = 3600000L
private const val DAY = HOUR * 24

private fun cutoff(at: Long, offset: Long, hour: Int): Long {
  val first = (at + offset) / DAY * DAY - offset + hour * HOUR
  return if (first > at) first else first + DAY
}

internal fun reconcileStreak(previous: JSONObject?, data: JSONObject) {
  val old = previous?.optJSONObject("clock") ?: return
  val clock = data.getJSONObject("clock")
  val at = clock.getLong("at")
  val offset = clock.getLong("offset")
  val before = old.getLong("at")
  val oldOffset = old.getLong("offset")
  val changes = clock.getLong("changes") - old.getLong("changes")
  val prior = previous.getInt("streak")
  val start = if (data.getInt("today") > 0) 0 else 1
  val streak = data.getInt("streak")
  val travel = when {
    at < before -> JSONObject().put("earliest",at).put("latest",at)
    offset != oldOffset || changes > 1 -> {
      val change = clock.getLong("changedAt")
      val latest = if (changes == 1L && change in before..at) change else at
      val window = JSONObject().put("earliest",before).put("latest",latest)
      if ((before+oldOffset)/HOUR == (latest+oldOffset)/HOUR && changes <= 1 &&
        !previous.optBoolean("streakPending") && previous.optInt("today") > 0 &&
        offset != oldOffset && clock.optString("zone") != old.optString("zone")) window.put("creditedStreak",prior)
      window
    }
    else -> previous.optJSONObject("travel") ?: return
  }
  val latest = travel.getLong("latest")
  val gap = start + streak
  if (gap > 0 && at - (gap + 1) * DAY >= latest) return
  data.put("travel",travel)
  if (travel.has("creditedStreak")) {
    val outcomes = mutableSetOf<Int>()
    for (hour in 0..23) for (change in listOf(travel.getLong("earliest"),latest)) {
      val days = ((cutoff(at,offset,hour)-cutoff(change,offset,hour))/DAY).toInt()
      outcomes.add(if (days > gap) streak else travel.getInt("creditedStreak") + maxOf(0,days-start))
    }
    if (outcomes.size == 1) {
      data.put("streak",outcomes.first())
      return
    }
  }
  data.put("streak",maxOf(prior,minOf(streak,((at-latest)/DAY).toInt()-start))).put("streakPending",true)
}
