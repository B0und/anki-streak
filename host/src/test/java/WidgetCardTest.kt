package com.ankistreak.anime

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class WidgetCardTest {
  @Test fun launcherUsesStableWholeDpFrames() {
    // Android 16 Launcher3 reports a 572 × 255 px compact widget at 2x density.
    val header = 127.5f - 54f
    val cell = (286f - 81f - 12f) / 3
    assertEquals(73f, header.frameDp.value, 0f)
    assertEquals(64f, cell.frameDp.value, 0f)
  }

  // Captured by evaluating v1.5.0's widgetProps and AnkiStreak JSX at the same bounds.
  @Test fun stableLayoutCases() {
    val catalog = JSONObject(File("../.nsh-build/assets/widgets.json").readText())
    val cases = JSONArray(checkNotNull(javaClass.getResource("/stable.json")).readText())
    assertEquals(67,cases.length())
    for (index in 0 until cases.length()) {
      val item = cases.getJSONObject(index)
      val happy = item.getBoolean("happy")
      val data = JSONObject().put("kind","ready").put("today",if(happy) 21 else 0)
        .put("newToday",3).put("dueReviews",3).put("streak",14).put("dailyReviewed",112)
        .put("dailyLearned",12).put("streakPending",item.getBoolean("pending"))
        .put("history",JSONObject("""{"counts":[1,0,1,1,0],"todayRow":4}"""))
      val theme = catalog.getJSONObject("themes").getJSONObject(item.getString("themeId"))
      val card = WidgetCard(item.getDouble("width").toFloat(),item.getDouble("height").toFloat(),
        item.getString("layout"),data,theme,catalog.getJSONObject(item.getString("language")),happy,25,20,5)
      val texts = item.getJSONArray("text")
      val images = item.getJSONArray("images")
      val image = images.getJSONArray(images.length()-1)
      with(card) {
        assertEquals(item.getString("background"),theme.getString("card")+"bf")
        assertEquals(image.getDouble(1), (if(pulse) rail-pulseInset else imageHeight*aspect).toDouble(),.001)
        assertEquals(image.getDouble(2), (if(pulse) pulsePortrait else imageHeight).toDouble(),.001)
        assertEquals(texts.getJSONArray(0).getString(0),value)
        val font = when { pulse -> pulseFont; week -> weekFont; else -> valueSize }
        assertEquals(texts.getJSONArray(0).getDouble(1),font.toDouble(),.001)
        assertEquals(texts.getJSONArray(1).getString(0),caption)
        if (!quests && !pulse) {
          assertEquals(texts.getJSONArray(2).getString(0),secondary)
          assertEquals(texts.getJSONArray(2).getString(2),theme.getString("accent"))
          if (layout=="current" && !week) assertEquals(texts.getJSONArray(3).getString(0),averages)
        }
        if (week) {
          assertEquals(10,texts.length())
          assertEquals("missed",day(1))
          assertEquals(if(happy) "today-reviewed" else "today",day(4))
          assertEquals("future",day(5))
        }
        if (pulse) {
          assertEquals(4,images.length())
          assertEquals(texts.getJSONArray(0).getString(2),theme.getJSONObject("pulse").getString("hero"))
          assertEquals(texts.getJSONArray(3).getString(0),streak.toString())
        }
        if (quests && tall) assertEquals(6,texts.length())
      }
    }
  }
}
