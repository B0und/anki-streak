package com.ankistreak.anime

import android.app.PendingIntent
import android.app.job.*
import android.appwidget.*
import android.content.*
import android.graphics.*
import android.os.Bundle
import android.widget.ImageView
import android.widget.RemoteViews
import com.longbridge.nsh.NshComponent
import org.json.JSONObject
import java.time.LocalDateTime
import java.util.concurrent.Executors
import kotlin.math.*

internal val Context.settings get() = getSharedPreferences("anki-streak-settings", Context.MODE_PRIVATE)
internal val Context.widgetPrefs get() = WidgetTheme.preferences(this)
internal val Context.manager get() = AppWidgetManager.getInstance(this)
internal val Context.provider get() = ComponentName(this, AnkiStreakProvider::class.java)
internal val Context.cached get() = runCatching { JSONObject(settings.getString("last-review-activity", null)!!) }.getOrNull()
internal fun Context.ru() = when (settings.getString("language","system")) {
  "system" -> resources.configuration.locales[0].language == "ru"
  else -> settings.getString("language","") == "ru"
}

internal object Study {
  private val publication = Publication()
  private val worker = Executors.newSingleThreadExecutor()
  private val callbacks = mutableListOf<(JSONObject) -> Unit>()
  @Synchronized fun refresh(context: Context, done: (JSONObject) -> Unit = {}) {
    callbacks.add(done)
    if (callbacks.size > 1) return
    val app = context.applicationContext
    worker.execute {
      val data = runCatching { JSONObject(StudyReader(app).readActivity(app)) }
        .getOrElse { app.cached ?: JSONObject().put("kind", "unavailable") }
      if (data.optString("kind") == "ready") {
        runCatching {
          reconcileStreak(app.cached, data)
          app.settings.edit().putString("last-review-activity", data.toString()).apply()
          reward(app, data)
        }.onFailure { android.util.Log.e("Study","Could not save review activity",it) }
      }
      runCatching { publish(app, data) }
      val listeners = synchronized(this) { callbacks.toList().also { callbacks.clear() } }
      listeners.forEach { runCatching { it(data) } }
    }
  }

  private fun reward(app: Context, data: JSONObject) {
    val p = app.settings
    val milestone = p.getString("milestone","firstReview")!!
    val today = data.optInt("today")
    val streak = data.optInt("streak")
    if (today == 0) return
    val target = p.getString(milestone,null)?.toIntOrNull()?.coerceAtLeast(1)
    val hit = when (milestone) {
      "reviewTarget" -> today >= (target ?: 20)
      "newTarget" -> data.optInt("newToday") >= (target ?: 5)
      "finishDue" -> data.optInt("dueReviews") == 0
      "streakTarget" -> !data.optBoolean("streakPending") && streak > 0 && streak % (target ?: 7) == 0
      else -> true
    }
    if (hit) Rewards(app).record(LocalDateTime.now().minusHours(4).toLocalDate().toString(),
      p.getString("animate",null) != "off", p.getString("notifications",null) == "on",
      if (app.ru()) "Цель достигнута!" else "Milestone reached!", "Anki Streak", "Anki Streak")
  }

  fun redraw(context: Context) {
    publication.invalidate()
    val app = context.applicationContext
    worker.execute { publish(app, app.cached ?: JSONObject()) }
  }

  private fun publish(app: Context, data: JSONObject) {
    for (id in app.manager.getAppWidgetIds(app.provider)) {
      val ticket = publication.begin()
      val options = app.manager.getAppWidgetOptions(id)
      val w = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 300).coerceIn(100, 640)
      val h = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 92).coerceIn(52, 400)
      val views = RemoteViews(app.packageName, R.layout.widget)
      views.setImageViewBitmap(R.id.card, render(app, data, w, h))
      views.setOnClickPendingIntent(R.id.card, PendingIntent.getActivity(app, 0, Intent(app, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
      publication.submit(ticket) { app.manager.updateAppWidget(id, views) }
    }
  }
}

private fun render(app: Context, data: JSONObject, w: Int, h: Int, preview: Map<*, *>? = null): Bitmap {
  val size = if (h >= 140) "tall" else "compact"
  val layout = preview?.get("layout") as? String ?: app.settings.getString("layout-$size",app.settings.getString("layout","current"))
  val theme = if (preview == null) WidgetTheme.selected(app) else WidgetTheme.fromId(preview["theme"] as? String)
  val happy = preview?.get("happy") as? Boolean ?: (data.optInt("today") > 0)
  val portrait = if (happy) theme.happyPortrait else theme.waitingPortrait
  val image = Bitmap.createBitmap(w * 2, h * 2, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(image)
  canvas.scale(2f,2f)
  val ink = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  val transparency = preview?.get("opacity")?.toString()?.toIntOrNull() ?: app.widgetPrefs.getInt("backgroundTransparency",0)
  val alpha = 255 * (100 - transparency.coerceIn(0,100)) / 100
  ink.color = Color.argb(alpha, 12, 16, 20)
  canvas.drawRoundRect(0f,0f,w.toFloat(),h.toFloat(),18f,18f,ink)
  val art = BitmapFactory.decodeResource(app.resources,portrait,BitmapFactory.Options().apply { inSampleSize = 2 })
  val aw = min(w * .43f,h * art.width.toFloat()/art.height)
  val ah = aw * art.height / art.width
  val x = if (layout == "studyPulse") 0f else w-aw
  canvas.drawBitmap(art,null,RectF(x,h-ah,x+aw,h.toFloat()),ink)
  val left = if (x == 0f) aw + 6 else 12f
  val width = w-aw-18
  val ru = app.ru()
  val reviews = data.optInt("today")
  val streak = data.optInt("streak").toString() + if (data.optBoolean("streakPending")) "…" else ""
  val ready = data.optString("kind") == "ready"
  val lines = when {
    !ready -> listOf("Anki Streak", if (ru) "Открыть AnkiDroid" else "Connect AnkiDroid")
    layout == "first" -> listOf("$streak",if (ru) "Дней подряд" else "Day streak")
    layout == "focus" -> listOf("$reviews",if (ru) "Сегодня" else "Reviews today")
    layout == "dailyQuests" -> listOf(if (ru) "Цели" else "Daily quests",
      "$reviews / ${app.settings.getString("reviewTarget","20")}  ·  ${data.optInt("newToday")} / ${app.settings.getString("newTarget","5")}",
      (if (ru) "Осталось " else "Due ") + data.optInt("dueReviews"))
    else -> listOf("$reviews " + if (ru) "сегодня" else "today",
      "$streak " + if (ru) "дней подряд" else "day streak",
      "Ø ${data.optInt("dailyReviewed")}   +${data.optInt("dailyLearned")}")
  }
  val step = h.toFloat() / (lines.size+1)
  lines.forEachIndexed { index, line ->
    ink.color = if(index == 0) Color.WHITE else Color.rgb(185,230,222)
    ink.typeface = Typeface.DEFAULT_BOLD
    ink.textSize = min(step * (if(index == 0) 1.15f else .77f),if(index == 0) 42f else 18f)
    if (ink.measureText(line) > width) ink.textSize *= width / ink.measureText(line)
    canvas.drawText(line,left,step*(index+1) + ink.textSize*.33f,ink)
  }
  return image
}

class Preview(private val context: Context): NshComponent {
  private val image = ImageView(context)
  override fun view() = image
  override fun setProp(name: String, value: Any?) {
    val sample = value as? Map<*,*> ?: return
    image.setImageBitmap(render(context,context.cached ?: JSONObject(),(sample["width"] as Number).toInt(),
      (sample["height"] as Number).toInt(),sample))
  }
}

class AnkiStreakProvider: AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    schedule(context)
    Study.redraw(context)
    val pending = goAsync()
    Study.refresh(context) { pending.finish() }
  }
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = Study.redraw(context)
}

fun schedule(context: Context) {
  val scheduler = context.getSystemService(JobScheduler::class.java)
  if (scheduler.getPendingJob(421) == null) scheduler.schedule(JobInfo.Builder(421, ComponentName(context,RefreshJob::class.java))
    .setPeriodic(900000L).build())
}

class RefreshJob: JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Study.refresh(this) { jobFinished(params,false) }
    return true
  }
  override fun onStopJob(params: JobParameters) = true
}
