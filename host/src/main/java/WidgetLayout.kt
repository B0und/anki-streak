package com.ankistreak.anime

import android.graphics.Bitmap
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.util.TypedValue
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.*
import androidx.glance.action.clickable
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.layout.*
import androidx.glance.text.*
import androidx.glance.unit.ColorProvider
import kotlin.math.*

private val base = GlanceModifier
// Stable converted size and width arguments to whole dp at the layout boundary.
// Keep fractional precision for font sizes and glyph alignment.
internal val Float.frameDp get() = toInt().dp
private val ivory = Color(0xFFFFFDF8)
private val gray = Color(0xFFDDD7CF)
private val muted = Color(0xFFBDB5AB)
private fun color(hex: String) = Color(android.graphics.Color.parseColor(hex))
private val WidgetCard.accent get() = color(palette.getString("accent"))
private fun WidgetCard.surface(hex: String) = color(hex).copy(alpha = ((1.0 - transparency / 100.0) * 255).roundToInt() / 255f)

@Composable
private fun metric(value: String, ink: Color, size: Float, modifier: GlanceModifier = base,
                   bold: Boolean = false, lines: Int = 1, rail: Float? = null) {
  val aligned = if (rail == null) modifier else {
    val metrics = LocalContext.current.resources.displayMetrics
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
      textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, metrics)
    }
    val bounds = Rect()
    paint.getTextBounds(value, 0, value.length, bounds)
    modifier.padding(start = max(0f, rail - bounds.left / metrics.density).dp)
  }
  Text(value, aligned, style = TextStyle(color = ColorProvider(ink), fontSize = size.sp,
    fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal), maxLines = lines)
}

@Composable
internal fun WidgetCard.content(portrait: Int, preview: Boolean, portraitBitmap: Bitmap? = null) {
  val root = if (preview) base.fillMaxSize() else base.fillMaxSize().clickable(actionStartActivity(android.content.Intent(LocalContext.current, MainActivity::class.java)))
  val image = if (portraitBitmap != null) ImageProvider(portraitBitmap) else ImageProvider(portrait)
  Column {
    if (pulse) pulseCard(root, image) else {
      val background = surface(palette.getString(if (ready) "card" else "shade"))
      Box(root.background(background).cornerRadius(WidgetLayoutModel.cardRadius.dp), contentAlignment = Alignment.Center) {
        if (!ready) {
          Row(base.width(min(WidgetLayoutModel.unreadyRowMaxWidth,w-16).dp), verticalAlignment = Alignment.CenterVertically) {
            Image(image, null, base.size((if (narrow) WidgetLayoutModel.unreadyNarrowImageWidth else WidgetLayoutModel.unreadyImageWidth).dp,WidgetLayoutModel.unreadyImageHeight.dp), contentScale = ContentScale.Fit)
            val status = when (data.optString("kind")) {
              "loading" -> "refreshing"
              "unavailable" -> "reviewsUnavailable"
              else -> "connectWidget"
            }
            val message = if (data.has("streak")) label("widgetStreak").replace("{count}", streak.toString()) + "\n" + label(status) else label(status)
            metric(message, ivory, WidgetLayoutModel.unreadyMessageSize, base.padding(start=WidgetLayoutModel.unreadyMessageStart.dp), lines=WidgetLayoutModel.unreadyMessageLines)
          }
        } else Column {
          Box(base.size(w.frameDp,available.frameDp)) {
            Box(base.fillMaxSize().padding(end=(if (week) margin else WidgetLayoutModel.portraitEndPadding).dp), contentAlignment=Alignment.BottomEnd) {
              Image(image, null, base.size((imageHeight*aspect).frameDp,imageHeight.frameDp), contentScale=ContentScale.Fit)
            }
            if (week) weekSummary() else summary()
          }
          if (questFooter > 0) questBars()
          if (week) weekBars(background)
        }
      }
    }
  }
}

@Composable
private fun WidgetCard.summary() {
  Box(base.size(w.frameDp,textHeight.frameDp).padding(start=margin.dp), contentAlignment=Alignment.CenterStart) {
    Column(base.width(textWidth.frameDp)) {
      metric(value, ivory, valueSize, bold=true)
      metric(caption, gray, labelSize, lines=if (narrow && !short) 2 else 1)
      if (quests) {
        val segment = (floor(textWidth/4)-4).coerceIn(WidgetLayoutModel.questSegmentMin,WidgetLayoutModel.questSegmentMax)
        Row(base.padding(top=(if(short) WidgetLayoutModel.questRowTopShort else WidgetLayoutModel.questRowTop).dp)) {
          repeat(4) { i ->
            Box(base.padding(end=WidgetLayoutModel.questSegmentEnd.dp)) {
              Box(base.size(segment.dp,(if(short) WidgetLayoutModel.questSegmentHeightShort else WidgetLayoutModel.questSegmentHeight).dp)
                .background(if (i < completed) accent else accent.copy(alpha=WidgetLayoutModel.questSegmentAlpha/255f)).cornerRadius(WidgetLayoutModel.questSegmentRadius.dp)) {}
            }
          }
        }
      } else {
        metric(secondary, accent, when { short -> WidgetLayoutModel.secondarySizeShort; narrow -> WidgetLayoutModel.secondarySizeNarrow; else -> WidgetLayoutModel.secondarySize },
          base.padding(top=(if(short) WidgetLayoutModel.secondaryTopShort else WidgetLayoutModel.secondaryTop).dp), bold=true, lines=if(short) 1 else 2)
      }
      if (layout == "current") metric(averages, gray, WidgetLayoutModel.averagesSize, base.padding(top=(if(short) WidgetLayoutModel.averagesTopShort else WidgetLayoutModel.averagesTop).dp))
    }
  }
}

@Composable
private fun WidgetCard.questBars() {
  val width = floor((w-2*margin)/2)
  val track = width-WidgetLayoutModel.questTrackInset
  val font = if (narrow) WidgetLayoutModel.questFontNarrow else WidgetLayoutModel.questFont
  Column {
    Box(base.size(w.frameDp,1.dp).background(accent.copy(alpha=WidgetLayoutModel.questDividerOpacity))) {}
    Row(base.size(w.frameDp,(questFooter-1).dp), horizontalAlignment=Alignment.CenterHorizontally,
      verticalAlignment=Alignment.CenterVertically) {
      for ((name,count,target) in listOf(Triple("shortReviews",today,reviewGoal), Triple("newCards",learned,newGoal))) {
        val done = min(count,target)
        val fill = (track*done/target).roundToInt()
        Column(base.width(width.dp).padding(horizontal=WidgetLayoutModel.questColumnPadding.dp)) {
          Row(base.width(track.dp), verticalAlignment=Alignment.CenterVertically) {
            metric(label(name),gray,font)
            metric("$done/$target",accent,font,base.padding(start=WidgetLayoutModel.questLabelGap.dp),bold=true)
          }
          Box(base.padding(top=WidgetLayoutModel.questBarTop.dp)) {
            Box(base.size(track.dp,WidgetLayoutModel.questBarHeight.dp).background(accent.copy(alpha=WidgetLayoutModel.questTrackAlpha/255f)).cornerRadius(WidgetLayoutModel.questBarRadius.dp),
              contentAlignment=Alignment.CenterStart) {
              if (fill>0) Box(base.size(fill.dp,WidgetLayoutModel.questBarHeight.dp).background(accent).cornerRadius(WidgetLayoutModel.questBarRadius.dp)) {}
            }
          }
        }
      }
    }
  }
}

@Composable
private fun WidgetCard.weekSummary() {
  val gap = weekGap
  val captionSize = weekCaptionSize
  val area = weekArea
  val font = weekFont
  val top = ceil(font)
  Box(base.fillMaxSize()) {
    Box(base.size(w.frameDp,area.frameDp), contentAlignment=Alignment.CenterStart) {
      Box(base.size((weekWidth+margin).dp,(top+ceil(captionSize*WidgetLayoutModel.weekCaptionHeightFactor)).dp)) {
        metric(value,ivory,font,bold=true,rail=margin)
        metric(caption,muted,captionSize,base.padding(top=top.dp),rail=margin)
      }
    }
    Box(base.fillMaxSize().padding(bottom=gap.dp), contentAlignment=Alignment.BottomStart) {
      metric(secondary,accent,streakSize,base.width((weekWidth+margin).dp),bold=true,rail=margin)
    }
  }
}

@Composable
private fun WidgetCard.weekBars(background: Color) {
  val gap = if (narrow) WidgetLayoutModel.weekBarGapNarrow else WidgetLayoutModel.weekBarGap
  val pitch = (w.roundToInt() - 2*margin + gap)/7
  Column {
    Box(base.size(w.frameDp,1.dp).background(accent.copy(alpha=WidgetLayoutModel.weekDividerOpacity))) {}
    Row(base.size(w.frameDp,(weekFooter-1).dp).padding(start=margin.dp,end=margin.dp,top=(if(narrow) WidgetLayoutModel.weekRowTopNarrow else WidgetLayoutModel.weekRowTop).dp)) {
      listOf("Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday").forEachIndexed { index, name ->
        val width = ((index+1)*pitch).roundToInt() - (index*pitch).roundToInt() - gap
        val state = day(index)
        val current = state.startsWith("today")
        val fill = when (state) { "future" -> accent.copy(alpha=WidgetLayoutModel.weekFutureAlpha/255f); "missed" -> accent.copy(alpha=WidgetLayoutModel.weekMissedAlpha/255f); else -> accent }
        Box(base.padding(end=(if(index==6) 0f else gap).dp)) {
          Column(base.width(width.dp), horizontalAlignment=Alignment.CenterHorizontally) {
            Box(base.size(width.dp,WidgetLayoutModel.weekBarHeight.dp).background(fill), contentAlignment=Alignment.Center) {
              if (state=="today") Box(base.size((width-WidgetLayoutModel.weekTodayInset).dp,WidgetLayoutModel.weekTodayHeight.dp).background(background)) {}
            }
            metric(label("widget$name"), if(current) Color(0xFFD4CCC0) else muted, if(narrow) WidgetLayoutModel.weekLabelSizeNarrow else WidgetLayoutModel.weekLabelSize,
              base.padding(top=WidgetLayoutModel.weekLabelTop.dp), bold=current)
          }
        }
      }
    }
  }
}

@Composable
private fun WidgetCard.pulseCard(root: GlanceModifier, image: ImageProvider) {
  val colors = palette.getJSONObject("pulse")
  val detail = color(colors.getString("value"))
  val labelColor = color(colors.getString("label"))
  val metrics = listOf(
    Triple(label("pulseStreak"), streak.toString(), R.drawable.widget_pulse_streak),
    Triple(label("pulseReviews"), reviews, R.drawable.widget_pulse_reviews),
    Triple(label("pulseNew"), newCards, R.drawable.widget_pulse_new))
  val inset = pulseInset
  val width = w-rail-inset
  val footer = pulseFooter
  val header = h-footer
  val cell = min(WidgetLayoutModel.pulseCellMax,width/3)
  val icon = minOf(WidgetLayoutModel.pulseIconMax,footer*WidgetLayoutModel.pulseIconFooterFactor,cell*WidgetLayoutModel.pulseIconCellFactor)
  val small = minOf(WidgetLayoutModel.pulseLabelMax,footer*WidgetLayoutModel.pulseLabelFooterFactor,(cell-WidgetLayoutModel.pulseLabelCellInset)/(metrics.maxOf { it.first.length }*WidgetLayoutModel.pulseLabelCharFactor))
  val number = minOf(WidgetLayoutModel.pulseNumberMax,footer*WidgetLayoutModel.pulseNumberFooterFactor,(cell-icon-WidgetLayoutModel.pulseNumberCellInset)/(metrics.maxOf { it.second.length }*WidgetLayoutModel.pulseNumberCharFactor))
  val portrait = pulsePortrait
  val font = pulseFont
  val captionWidth = width-ceil(font*value.length*WidgetLayoutModel.pulseValueCharFactor)-WidgetLayoutModel.pulseValueGap
  Box(root.appWidgetBackground().cornerRadius(WidgetLayoutModel.pulseRadius.dp), contentAlignment=Alignment.BottomStart) {
    Column {
      Box(base.size(w.frameDp,header.frameDp).background(surface(colors.getString("surface"))).padding(top=WidgetLayoutModel.pulseHeaderTop.dp,end=inset.dp),
        contentAlignment=Alignment.CenterStart) {
        Row(verticalAlignment=Alignment.Bottom) {
          metric(value,color(colors.getString("hero")),font,bold=true,rail=rail)
          metric(caption,labelColor,minOf(WidgetLayoutModel.pulseCaptionMax,header*WidgetLayoutModel.pulseCaptionHeaderFactor,(captionWidth-WidgetLayoutModel.pulseCaptionInset)/(caption.length*WidgetLayoutModel.pulseCaptionCharFactor)),
            base.width(captionWidth.frameDp).padding(start=WidgetLayoutModel.pulseCaptionStart.dp,bottom=floor(font*WidgetLayoutModel.pulseCaptionBottomFactor).dp))
        }
      }
      Row(base.size(w.frameDp,footer.frameDp).background(surface(colors.getString("footer"))).padding(start=rail.dp,end=inset.dp),
        verticalAlignment=Alignment.CenterVertically) {
        for ((name,count,drawable) in metrics) {
          Box(base.size(cell.frameDp,footer.frameDp), contentAlignment=Alignment.CenterStart) {
            Column {
              metric(name,labelColor,small)
              Row(verticalAlignment=Alignment.CenterVertically) {
                Image(ImageProvider(drawable),null,base.size(icon.frameDp),colorFilter=ColorFilter.tint(ColorProvider(detail)))
                metric(count,detail,number,rail=WidgetLayoutModel.pulseNumberRail)
              }
            }
          }
        }
      }
    }
    Box(base.size(rail.dp,portrait.frameDp), contentAlignment=Alignment.BottomCenter) {
      Image(image,null,base.size((rail-inset).frameDp,portrait.frameDp),contentScale=ContentScale.Fit)
    }
  }
}
