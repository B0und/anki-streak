package com.ankistreak.anime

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
internal fun WidgetCard.content(portrait: Int, preview: Boolean) {
  val root = if (preview) base.fillMaxSize() else base.fillMaxSize().clickable(actionStartActivity(android.content.Intent(LocalContext.current, MainActivity::class.java)))
  val image = ImageProvider(portrait)
  Column {
    if (pulse) pulseCard(root, image) else {
      val background = surface(palette.getString(if (ready) "card" else "shade"))
      Box(root.background(background).cornerRadius(20.dp), contentAlignment = Alignment.Center) {
        if (!ready) {
          Row(base.width(min(260f,w-16).dp), verticalAlignment = Alignment.CenterVertically) {
            Image(image, null, base.size((if (narrow) 49 else 65).dp,48.dp), contentScale = ContentScale.Fit)
            val status = when (data.optString("kind")) {
              "loading" -> "refreshing"
              "unavailable" -> "reviewsUnavailable"
              else -> "connectWidget"
            }
            val message = if (data.has("streak")) label("widgetStreak").replace("{count}", streak.toString()) + "\n" + label(status) else label(status)
            metric(message, ivory, 13f, base.padding(start=8.dp), lines=3)
          }
        } else Column {
          Box(base.size(w.frameDp,available.frameDp)) {
            Box(base.fillMaxSize().padding(end=(if (week) margin else 6f).dp), contentAlignment=Alignment.BottomEnd) {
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
        val segment = (floor(textWidth/4)-4).coerceIn(6f,24f)
        Row(base.padding(top=(if(short) 4 else 7).dp)) {
          repeat(4) { i ->
            Box(base.padding(end=4.dp)) {
              Box(base.size(segment.dp,(if(short) 4 else 5).dp)
                .background(if (i < completed) accent else accent.copy(alpha=0x37/255f)).cornerRadius(2.dp)) {}
            }
          }
        }
      } else {
        metric(secondary, accent, when { short -> 11f; narrow -> 14f; else -> 18f },
          base.padding(top=(if(short) 4 else 12).dp), bold=true, lines=if(short) 1 else 2)
      }
      if (layout == "current") metric(averages, gray, 10f, base.padding(top=(if(short) 0 else 4).dp))
    }
  }
}

@Composable
private fun WidgetCard.questBars() {
  val width = floor((w-2*margin)/2)
  val track = width-12
  val font = if (narrow) 10f else 13f
  Column {
    Box(base.size(w.frameDp,1.dp).background(accent.copy(alpha=.2f))) {}
    Row(base.size(w.frameDp,(questFooter-1).dp), horizontalAlignment=Alignment.CenterHorizontally,
      verticalAlignment=Alignment.CenterVertically) {
      for ((name,count,target) in listOf(Triple("shortReviews",today,reviewGoal), Triple("newCards",learned,newGoal))) {
        val done = min(count,target)
        val fill = (track*done/target).roundToInt()
        Column(base.width(width.dp).padding(horizontal=6.dp)) {
          Row(base.width(track.dp), verticalAlignment=Alignment.CenterVertically) {
            metric(label(name),gray,font)
            metric("$done/$target",accent,font,base.padding(start=6.dp),bold=true)
          }
          Box(base.padding(top=5.dp)) {
            Box(base.size(track.dp,4.dp).background(accent.copy(alpha=0x37/255f)).cornerRadius(2.dp),
              contentAlignment=Alignment.CenterStart) {
              if (fill>0) Box(base.size(fill.dp,4.dp).background(accent).cornerRadius(2.dp)) {}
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
      Box(base.size((weekWidth+margin).dp,(top+ceil(captionSize*1.3f)).dp)) {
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
  val gap = if (narrow) 5 else 6
  val pitch = (w.roundToInt() - 2*margin + gap)/7
  Column {
    Box(base.size(w.frameDp,1.dp).background(accent.copy(alpha=.2f))) {}
    Row(base.size(w.frameDp,(weekFooter-1).dp).padding(start=margin.dp,end=margin.dp,top=(if(narrow) 7 else 10).dp)) {
      listOf("Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday").forEachIndexed { index, name ->
        val width = ((index+1)*pitch).roundToInt() - (index*pitch).roundToInt() - gap
        val state = day(index)
        val current = state.startsWith("today")
        val fill = when (state) { "future" -> accent.copy(alpha=0x1A/255f); "missed" -> accent.copy(alpha=0x44/255f); else -> accent }
        Box(base.padding(end=(if(index==6) 0 else gap).dp)) {
          Column(base.width(width.dp), horizontalAlignment=Alignment.CenterHorizontally) {
            Box(base.size(width.dp,5.dp).background(fill), contentAlignment=Alignment.Center) {
              if (state=="today") Box(base.size((width-2).dp,3.dp).background(background)) {}
            }
            metric(label("widget$name"), if(current) Color(0xFFD4CCC0) else muted, if(narrow) 9f else 11f,
              base.padding(top=4.dp), bold=current)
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
  val cell = min(70f,width/3)
  val icon = minOf(10f,footer*.34f,cell*.29f)
  val small = minOf(9f,footer*.30f,(cell-5)/(metrics.maxOf { it.first.length }*.65f))
  val number = minOf(12.5f,footer*.42f,(cell-icon-7)/(metrics.maxOf { it.second.length }*.74f))
  val portrait = pulsePortrait
  val font = pulseFont
  val captionWidth = width-ceil(font*value.length*.65f)-6
  Box(root.appWidgetBackground().cornerRadius(11.dp), contentAlignment=Alignment.BottomStart) {
    Column {
      Box(base.size(w.frameDp,header.frameDp).background(surface(colors.getString("surface"))).padding(top=2.dp,end=inset.dp),
        contentAlignment=Alignment.CenterStart) {
        Row(verticalAlignment=Alignment.Bottom) {
          metric(value,color(colors.getString("hero")),font,bold=true,rail=rail)
          metric(caption,labelColor,minOf(7f,header*.16f,(captionWidth-5)/(caption.length*.65f)),
            base.width(captionWidth.frameDp).padding(start=5.dp,bottom=floor(font*.16f).dp))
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
                metric(count,detail,number,rail=3f)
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
