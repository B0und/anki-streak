package com.ankistreak.anime

import androidx.work.CoroutineWorker
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import android.appwidget.*
import android.content.*
import android.os.Bundle
import org.json.JSONObject
import java.time.LocalDateTime
import java.util.concurrent.Executors

internal val Context.settings get() = getSharedPreferences("anki-streak-settings", Context.MODE_PRIVATE)
internal val Context.widgetPrefs get() = WidgetTheme.preferences(this)
internal val Context.manager get() = AppWidgetManager.getInstance(this)
internal val Context.provider get() = ComponentName(this, AnkiStreakProvider::class.java)
internal val Context.cached get() = runCatching { JSONObject(settings.getString("last-review-activity", null)!!) }.getOrNull()
internal fun Context.ru() = when (settings.getString("language","system")) {
  "system" -> resources.configuration.locales[0].language == "ru"
  else -> settings.getString("language","") == "ru"
}

internal fun celebrationDay(): String {
  val day = LocalDateTime.now().minusHours(4).toLocalDate()
  return "${day.year}-${day.monthValue}-${day.dayOfMonth}"
}

internal object Study {
  private val publication = Publication()
  private val worker = Executors.newSingleThreadExecutor()
  private var last: JSONObject? = null
  private val callbacks = mutableListOf<(JSONObject,Boolean) -> Unit>()

  @Synchronized fun refresh(context: Context, done: (JSONObject,Boolean) -> Unit) {
    callbacks.add(done)
    if (callbacks.size > 1) return
    val app = context.applicationContext
    worker.execute {
      // Requests arriving after this point may carry new Anki permission or deck choices.
      val listeners = synchronized(this) { callbacks.toList().also { callbacks.clear() } }
      val fresh = runCatching { JSONObject(StudyReader(app).readActivity(app)) }
        .onFailure { Reporting.failure("ankidroid.read",it) }.getOrNull()
      val data = fresh ?: last ?: app.cached ?: JSONObject().put("kind","unavailable")
      last = data
      if (fresh != null && data.optString("kind") == "ready") {
        runCatching {
          reconcileStreak(app.cached, data)
          app.settings.edit().putString("last-review-activity", data.toString())
            .putLong("lastCheck",System.currentTimeMillis()).apply()
          reward(app, data)
        }.onFailure { Reporting.failure("ankidroid.save",it) }
      }
      val success = runCatching { publish(app, data) }.getOrDefault(false) && fresh != null
      listeners.forEach { runCatching { it(data,success) } }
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
    if (hit) Rewards(app).record(celebrationDay(),
      p.getString("animate",null) != "off", p.getString("notifications",null) == "on",
      app.widgetLabels().getString("rewardToast"), app.widgetLabels().getString("cheers"), app.widgetLabels().getString("rewards"))
  }

  fun redraw(context: Context, change: () -> Unit = {}, done: (Boolean) -> Unit = {}) {
    publication.invalidate(change)
    val app = context.applicationContext
    worker.execute { done(runCatching { publish(app, last ?: app.cached ?: JSONObject()) }.getOrDefault(false)) }
  }

  private fun publish(app: Context, data: JSONObject): Boolean {
    var success = true
    for (id in app.manager.getAppWidgetIds(app.provider)) {
      val ticket = publication.begin()
      runCatching {
        val views = kotlinx.coroutines.runBlocking { app.widgetViews(app.manager.getAppWidgetOptions(id), data) }
        publication.submit(ticket) { app.manager.updateAppWidget(id, views) }
      }.onFailure { success = false; Reporting.failure("widget.publish",it) }
    }
    return success
  }
}

class AnkiStreakProvider: AppWidgetProvider() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED || intent.action == Intent.ACTION_LOCALE_CHANGED || intent.action == Intent.ACTION_BOOT_COMPLETED) {
      onUpdate(context,context.manager,context.manager.getAppWidgetIds(context.provider))
    } else super.onReceive(context,intent)
  }
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    schedule(context)
    Study.redraw(context)
    val pending = goAsync()
    Study.refresh(context) { _,_ -> pending.finish() }
  }
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
    val pending = goAsync()
    Study.redraw(context) { pending.finish() }
  }
}

fun schedule(context: Context) {
  val scheduler = context.getSystemService(android.app.job.JobScheduler::class.java)
  // Retire the beta.4 job without cancelling a WorkManager job that reused its ID.
  if (scheduler.getPendingJob(421)?.service?.className == "com.ankistreak.anime.RefreshJob") scheduler.cancel(421)
  WorkManager.getInstance(context).enqueueUniquePeriodicWork(
    "anki-streak-refresh", ExistingPeriodicWorkPolicy.KEEP,
    PeriodicWorkRequestBuilder<RefreshWorker>(15, TimeUnit.MINUTES).build()
  )
}

class RefreshWorker(context: Context, params: WorkerParameters): CoroutineWorker(context,params) {
  override suspend fun doWork(): Result = suspendCancellableCoroutine { continuation ->
    Study.refresh(applicationContext) { _,success ->
      if (continuation.isActive) continuation.resume(if (success) Result.success() else Result.retry())
    }
  }
}
