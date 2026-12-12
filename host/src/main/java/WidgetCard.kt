package com.ankistreak.anime

import org.json.JSONObject
import kotlin.math.*

internal fun sizeClass(w: Float, h: Float) = if (h >= 150 && h >= w * .52f) "tall" else "compact"

internal data class WidgetCard(
  val w: Float, val h: Float, val layout: String, val data: JSONObject,
  val palette: JSONObject, val labels: JSONObject, val happy: Boolean,
  val transparency: Int, val reviewGoal: Int, val newGoal: Int,
) {
  fun label(id: String) = labels.getString(id)
  val ready = data.optString("kind") == "ready"
  val tall = sizeClass(w,h) == "tall"
  val narrow = w < 240
  val quests = ready && layout == "dailyQuests"
  val week = ready && tall && layout == "current"
  val pulse = ready && !tall && layout == "studyPulse"
  val aspect = palette.getJSONObject("aspect").getDouble(if (happy) "happy" else "waiting").toFloat()
  val margin = if (narrow) 10f else 16f
  val questFooter = if (tall && quests && h >= 126) (if (narrow) 44f else 52f) else 0f
  val weekFooter = if (week) (if (narrow) 36f else 46f) else 0f
  val available = h - questFooter - weekFooter
  val short = (if (quests) available else h) < 100
  val stacked = tall && available >= max(230f, w * .82f)
  val textHeight = if (stacked) available * .42f else available
  val weekWidth = floor((w - 2*margin - 8) * .48f)
  val imageLimit = when {
    week -> w - 2*margin - weekWidth - 8
    stacked -> w * .88f
    !tall -> w * .46f
    quests -> w * .55f
    else -> w * .59f
  }
  val imageHeight = max(1f, min(if (stacked && !week) available - textHeight else available - 10,
    (imageLimit - if (week) 0 else 6) / aspect))
  val textWidth = max(1f, w - (if (stacked) margin else imageLimit) - margin)
  val today = data.optInt("today")
  val streak = data.optInt("streak")
  val pending = data.optBoolean("streakPending")
  val learned = data.optInt("newToday")
  val completed = listOf(today > 0, today >= reviewGoal, learned >= newGoal,
    today > 0 && data.optInt("dueReviews") == 0).count { it }
  val value = when {
    quests -> "$completed/4"
    layout == "first" -> streak.toString()
    else -> today.toString()
  }
  val caption = label(when {
    quests -> "widgetDailyQuests"
    pulse -> "pulseToday"
    week -> "widgetReviewed"
    layout == "first" && pending -> "streakPending"
    layout == "first" -> if (narrow && short) "shortStreak" else "streak"
    narrow && short -> "shortReviews"
    else -> "reviewed"
  })
  val secondary = label(when {
    layout == "first" -> "widgetReviewCount"
    pending -> "widgetStreakPending"
    narrow && short -> "widgetStreakCount"
    else -> "widgetStreak"
  }).replace("{count}", (if (layout == "first") today else streak).toString())
  val reviews = data.optInt("dailyReviewed").toString()
  val newCards = data.optInt("dailyLearned").toString()
  val averages = label("widgetAverages").replace("{reviews}",reviews).replace("{learned}",newCards)
  val numberMax = when { tall && narrow -> 42f; tall -> 64f; short -> 34f; else -> 52f }
  val valueSize = minOf(numberMax, textWidth/max(1f,value.length*.63f),
    textHeight * when { !short -> .45f; layout == "current" -> .29f; else -> .35f })
  val labelSize = if (narrow || short) 11f else 15f
  val weekGap = if(narrow) 7f else 10f
  val weekCaptionSize = min(labelSize,weekWidth/max(1f,caption.length*.55f))
  val streakSize = min(if(narrow) 14f else 18f,weekWidth/max(1f,secondary.length*.51f))
  val weekArea = available-ceil(streakSize*1.25f)-weekGap-4
  val weekFont = max(1f,minOf(numberMax,weekWidth/max(1f,value.length*.63f),(weekArea-weekCaptionSize*1.3f)/1.08f))
  val pulseInset = if(narrow) 8f else 12f
  val rail = floor(min(w*.285f,h*1.15f))
  val pulsePortrait = min(h-pulseInset,(rail-pulseInset*.8f)/aspect)
  val pulseFooter = (h*.42f).roundToInt().toFloat()
  val pulseFont = min((h-pulseFooter)*.57f,(w-rail-pulseInset)*.45f/(value.length*.62f))
  fun day(index: Int): String {
    val history = data.optJSONObject("history")
    val counts = history?.optJSONArray("counts")
    val row = history?.optInt("todayRow") ?: 0
    return when {
      index > row -> "future"
      index == row -> if (today > 0) "today-reviewed" else "today"
      counts != null && counts.optInt(counts.length()-1-row+index) > 0 -> "reviewed"
      else -> "missed"
    }
  }
}
