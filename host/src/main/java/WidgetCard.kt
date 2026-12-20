package com.ankistreak.anime

import org.json.JSONObject
import kotlin.math.*

internal fun sizeClass(w: Float, h: Float) =
  if (h >= WidgetLayoutModel.tallMinHeight && h >= w * WidgetLayoutModel.tallMinAspect) "tall" else "compact"

internal data class WidgetCard(
  val w: Float, val h: Float, val layout: String, val data: JSONObject,
  val palette: JSONObject, val labels: JSONObject, val happy: Boolean,
  val transparency: Int, val reviewGoal: Int, val newGoal: Int,
) {
  fun label(id: String) = labels.getString(id)
  val ready = data.optString("kind") == "ready"
  val tall = sizeClass(w,h) == "tall"
  val narrow = w < WidgetLayoutModel.narrowWidth
  val quests = ready && layout == "dailyQuests"
  val week = ready && tall && layout == "current"
  val pulse = ready && !tall && layout == "studyPulse"
  val aspect = palette.getJSONObject("aspect").getDouble(if (happy) "happy" else "waiting").toFloat()
  val margin = if (narrow) WidgetLayoutModel.cardMarginNarrow else WidgetLayoutModel.cardMargin
  val questFooter = if (tall && quests && h >= WidgetLayoutModel.questFooterMinHeight)
    (if (narrow) WidgetLayoutModel.questFooterHeightNarrow else WidgetLayoutModel.questFooterHeight) else 0f
  val weekFooter = if (week) (if (narrow) WidgetLayoutModel.weekFooterHeightNarrow else WidgetLayoutModel.weekFooterHeight) else 0f
  val available = h - questFooter - weekFooter
  val short = (if (quests) available else h) < WidgetLayoutModel.shortMaxHeight
  val stacked = tall && available >= max(WidgetLayoutModel.stackedMinHeight, w * WidgetLayoutModel.stackedMinAspect)
  val textHeight = if (stacked) available * WidgetLayoutModel.stackedTextHeightFactor else available
  val weekWidth = floor((w - 2*margin - WidgetLayoutModel.weekPortraitGap) * WidgetLayoutModel.weekWidthFactor)
  val imageLimit = when {
    week -> w - 2*margin - weekWidth - WidgetLayoutModel.weekPortraitGap
    stacked -> w * WidgetLayoutModel.stackedImageWidthFactor
    !tall -> w * WidgetLayoutModel.compactImageWidthFactor
    quests -> w * WidgetLayoutModel.questImageWidthFactor
    else -> w * WidgetLayoutModel.imageWidthFactor
  }
  val imageHeight = max(1f, min(if (stacked && !week) available - textHeight else available - WidgetLayoutModel.imageHeightInset,
    (imageLimit - if (week) 0f else WidgetLayoutModel.portraitFitInset) / aspect))
  val textWidth = max(1f, w - (if (stacked) margin else imageLimit) - margin)
  val today = data.optInt("today")
  val streak = data.optInt("streak")
  val learned = data.optInt("newToday")
  val completed = listOf(today > 0, today >= reviewGoal, learned >= newGoal,
    data.optBoolean("queueCleared")).count { it }
  val value = when {
    quests -> "$completed/4"
    layout == "first" -> streak.toString()
    else -> today.toString()
  }
  val caption = label(when {
    quests -> "widgetDailyQuests"
    pulse -> "pulseToday"
    week -> "widgetReviewed"
    layout == "first" -> if (narrow && short) "shortStreak" else "streak"
    narrow && short -> "shortReviews"
    else -> "reviewed"
  })
  val secondary = label(when {
    layout == "first" -> "widgetReviewCount"
    narrow && short -> "widgetStreakCount"
    else -> "widgetStreak"
  }).replace("{count}", (if (layout == "first") today else streak).toString())
  val reviews = data.optInt("dailyReviewed").toString()
  val newCards = data.optInt("dailyLearned").toString()
  val averages = label("widgetAverages").replace("{reviews}",reviews).replace("{learned}",newCards)
  val numberMax = when {
    tall && narrow -> WidgetLayoutModel.numberMaxTallNarrow
    tall -> WidgetLayoutModel.numberMaxTall
    short -> WidgetLayoutModel.numberMaxShort
    else -> WidgetLayoutModel.numberMaxCompact
  }
  val valueSize = minOf(numberMax, textWidth/max(1f,value.length*WidgetLayoutModel.valueCharFactor),
    textHeight * when { !short -> WidgetLayoutModel.valueHeightFactor; layout == "current" -> WidgetLayoutModel.valueHeightFactorCurrent; else -> WidgetLayoutModel.valueHeightFactorOther })
  val labelSize = if (narrow || short) WidgetLayoutModel.labelSizeSmall else WidgetLayoutModel.labelSize
  val weekGap = if(narrow) WidgetLayoutModel.weekGapNarrow else WidgetLayoutModel.weekGap
  val weekCaptionSize = min(labelSize,weekWidth/max(1f,caption.length*WidgetLayoutModel.weekCaptionCharFactor))
  val streakSize = min(if(narrow) WidgetLayoutModel.streakSizeNarrow else WidgetLayoutModel.streakSize,
    weekWidth/max(1f,secondary.length*WidgetLayoutModel.streakCharFactor))
  val weekArea = available-ceil(streakSize*WidgetLayoutModel.weekStreakHeightFactor)-weekGap-WidgetLayoutModel.weekAreaGap
  val weekFont = max(1f,minOf(numberMax,weekWidth/max(1f,value.length*WidgetLayoutModel.valueCharFactor),
    (weekArea-weekCaptionSize*WidgetLayoutModel.weekCaptionHeightFactor)/WidgetLayoutModel.weekFontHeightFactor))
  val pulseInset = if(narrow) WidgetLayoutModel.pulseInsetNarrow else WidgetLayoutModel.pulseInset
  val rail = floor(min(w*WidgetLayoutModel.pulseRailWidthFactor,h*WidgetLayoutModel.pulseRailHeightFactor))
  val pulsePortrait = min(h-pulseInset,(rail-pulseInset*WidgetLayoutModel.pulseRailInsetFactor)/aspect)
  val pulseFooter = (h*WidgetLayoutModel.pulseFooterFactor).roundToInt().toFloat()
  val pulseFont = min((h-pulseFooter)*WidgetLayoutModel.pulseFontHeightFactor,
    (w-rail-pulseInset)*WidgetLayoutModel.pulseFontWidthFactor/(value.length*WidgetLayoutModel.pulseFontCharFactor))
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
