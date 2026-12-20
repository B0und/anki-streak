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
  val current = Study.current()
  return when (current.optString("kind")) {
    "ready", "unavailable" -> current.optString("rewardDay")
    else -> ""
  }
}

internal fun redrawNeedsRead(kind: String) = kind in REDRAW_READ_KINDS

internal object Study {
  private val publication = Publication()
  private val worker = Executors.newSingleThreadExecutor()
  private val history = HistoryCache()
  private var rebuild = false
  @Volatile private var last: JSONObject? = null
  fun current(): JSONObject {
    val data = last ?: return JSONObject().put("kind","loading")
    if (data.optString("kind") != "ready") return data
    val clock = data.getJSONObject("clock")
    val zone = java.util.TimeZone.getDefault()
    val now = System.currentTimeMillis()
    return if (now >= clock.getLong("at") && now < data.optLong("expiresAt", 0) &&
      zone.id == clock.getString("zone") && zone.getOffset(now) == clock.getInt("offset")) data
    else JSONObject().put("kind","loading")
  }
  private val callbacks = mutableListOf<(JSONObject,Boolean) -> Unit>()
  private const val EVENT_COALESCE_MS = 1_000L
  @Volatile private var lastReadAt = 0L
  private var pendingEventOnly = false

  fun refresh(context: Context, force: Boolean = false, event: Boolean = false, done: (JSONObject,Boolean) -> Unit) {
    if (event) {
      val snapshot = synchronized(this) {
        val elapsed = System.currentTimeMillis() - lastReadAt
        if (elapsed in 0 until EVENT_COALESCE_MS) current() else null
      }
      if (snapshot != null) {
        done(snapshot, snapshot.optString("kind") == "ready")
        return
      }
    }
    refreshInternal(context, force, event, done)
  }

  private fun refreshInternal(context: Context, force: Boolean, event: Boolean, done: (JSONObject,Boolean) -> Unit) {
    synchronized(this) {
      rebuild = rebuild || force
      callbacks.add(done)
      if (callbacks.size > 1) {
        pendingEventOnly = pendingEventOnly && event
        return
      }
      pendingEventOnly = event
      lastReadAt = System.currentTimeMillis()
    }
    val app = context.applicationContext
    worker.execute {
      try {
        // Requests arriving after this point may carry new Anki permission or deck choices.
        val (listeners, full, eventOnly) = synchronized(this) {
          Triple(callbacks.toList(), rebuild, pendingEventOnly).also {
            callbacks.clear(); rebuild = false; pendingEventOnly = false
          }
        }
        val ticket = publication.begin()
        val fresh = runCatching {
          JSONObject(StudyReader(app).readActivity(app, history, full))
        }.onFailure { Reporting.failure("ankidroid.read",it) }.getOrNull()
        if (fresh == null && eventOnly) {
          val ready = (last ?: app.cached)?.takeIf { it.optString("kind") == "ready" }
          if (ready != null) {
            last = ready
            listeners.forEach { runCatching { it(ready, false) } }
            return@execute
          }
        }
        val data = fresh ?: unavailableStudy(app)
        if (data.optString("kind") == "loading") {
          // Deck or reward settings changed while the study rules were running.
          refreshInternal(app, full, eventOnly) { latest, success ->
            listeners.forEach { runCatching { it(latest, success) } }
          }
          return@execute
        }
        if (data.optString("kind") != "ready") history.clear()
        val policy = data.remove("policy") as? JSONObject
        if (policy != null) data.put("expiresAt", policy.getLong("expiresAt"))
        last = data
        if (policy != null) {
          runCatching {
            app.settings.edit().putString("last-review-activity", policy.getString("snapshot"))
              .putLong("lastCheck",System.currentTimeMillis()).apply()
            Rewards.rememberOnboard(app, policy.getBoolean("onboard"))
            reward(app, policy)
          }.onFailure { Reporting.failure("ankidroid.save",it) }
        }
        val success = runCatching { publish(app, data, ticket) }.getOrDefault(false) && fresh != null
        listeners.forEach { runCatching { it(data,success) } }
      } finally {
        lastReadAt = System.currentTimeMillis()
      }
    }
  }
  private fun reward(app: Context, policy: JSONObject) {
    val decision = policy.optJSONObject("reward") ?: return
    val labels = app.widgetLabels()
    Rewards(app).record(decision, labels.getString("rewardToast"), labels.getString("cheers"), labels.getString("rewards"))
  }

  fun setExcluded(context: Context, ids: Set<String>) {
    publication.invalidate { context.widgetPrefs.edit().putStringSet(DUE_REVIEW_EXCLUDED_DECKS, ids).apply() }
  }

  fun redraw(context: Context, change: () -> Unit = {}, done: (Boolean) -> Unit = {}) {
    val ticket = publication.invalidate(change)
    val app = context.applicationContext
    worker.execute {
      val data = current()
      if (!publication.isCurrent(ticket)) done(true)
      else if (redrawNeedsRead(data.optString("kind"))) {
        // A launcher resize can start this process before an activity or worker runs.
        refresh(app) { _, success -> done(success) }
      } else done(runCatching { publish(app, data, ticket) }.getOrDefault(false))
    }
  }

  private fun publish(app: Context, data: JSONObject, ticket: Long): Boolean {
    var success = true
    for (id in app.manager.getAppWidgetIds(app.provider)) {
      if (!publication.isCurrent(ticket)) break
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
