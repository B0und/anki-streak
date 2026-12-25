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

private const val MAX_LOADING_RETRIES = 3

private fun sameConfiguredExclusions(values: org.json.JSONArray?, expected: Set<String>): Boolean {
  if (values == null) return false
  val actual = mutableSetOf<String>()
  for (index in 0 until values.length()) {
    actual.add(values.opt(index) as? String ?: return false)
  }
  return actual == expected
}

private fun currentReady(context: Context?, data: JSONObject): Boolean {
  val clock = data.optJSONObject("clock") ?: return false
  val now = System.currentTimeMillis()
  val zone = java.util.TimeZone.getDefault()
  if (now !in clock.optLong("at") until data.optLong("expiresAt", 0) ||
    zone.id != clock.optString("zone") || zone.getOffset(now) != clock.optInt("offset")) return false
  if (context == null) return true
  return clock.optLong("changes") == zoneChanges(context) &&
    sameConfiguredExclusions(data.optJSONArray("configuredExclusions"), context.excludedDecks())
}

internal const val DUE_REVIEW_EXCLUDED_DECKS = "dueReviewExcludedDecks"
internal val Context.settings get() = getSharedPreferences("anki-streak-settings", Context.MODE_PRIVATE)
internal val Context.widgetPrefs get() = WidgetTheme.preferences(this)
internal val Context.manager get() = AppWidgetManager.getInstance(this)
internal val Context.provider get() = ComponentName(this, AnkiStreakProvider::class.java)
internal fun studyZonePreferences(context: Context) =
  context.getSharedPreferences("anki-streak-study-zone", Context.MODE_PRIVATE)
internal fun zoneChanges(context: Context) = studyZonePreferences(context).safeLong("changes", 0)
internal fun bumpZoneChanges(context: Context) = studyZonePreferences(context).edit()
  .putLong("changes", zoneChanges(context) + 1).apply()
internal fun Context.excludedDecks(): Set<String> =
  runCatching { widgetPrefs.getStringSet(DUE_REVIEW_EXCLUDED_DECKS, emptySet()) }
    .getOrDefault(emptySet()) ?: emptySet()
internal fun Context.storeExcludedDecks(ids: Set<String>) =
  widgetPrefs.edit().putStringSet(DUE_REVIEW_EXCLUDED_DECKS, ids).apply()

internal fun SharedPreferences.safeString(key: String, fallback: String? = null): String? =
  runCatching { getString(key, fallback) }.getOrDefault(fallback)

internal fun SharedPreferences.safeLong(key: String, fallback: Long): Long =
  runCatching { getLong(key, fallback) }.getOrDefault(fallback)

internal fun canonicalGoal(value: Any?): String? {
  val text = value as? String ?: return null
  return text.toIntOrNull()?.takeIf { it in 1..MAX_GOAL && it.toString() == text }?.toString()
}

internal fun Context.storedGoal(key: String, fallback: Int): String =
  canonicalGoal(settings.safeString(key)) ?: fallback.toString()

internal fun Context.storedTransparency(): Int =
  runCatching { widgetPrefs.getInt("backgroundTransparency", 0) }.getOrDefault(0).coerceIn(0, 100)

internal fun Context.ru(): Boolean {
  val language = settings.safeString("language", "system")
  return if (language == "system") resources.configuration.locales[0].language == "ru"
  else language == "ru"
}

internal fun celebrationDay(): String = Study.current().optString("rewardDay")

internal object Study {
  private val publication = Publication()
  private val worker = Executors.newSingleThreadExecutor()
  private var rebuild = false
  @Volatile private var last: JSONObject? = null
  @Volatile private var appContext: Context? = null
  fun current(): JSONObject {
    val data = last ?: return JSONObject().put("kind","loading")
    if (data.optString("kind") != "ready") return data
    return if (currentReady(appContext, data)) data else JSONObject().put("kind","loading")
  }
  private val callbacks = mutableListOf<(JSONObject,Boolean) -> Unit>()
  @Volatile private var lastReadAt = 0L
  private var pendingEventOnly = false

  fun refresh(context: Context, force: Boolean = false, event: Boolean = false, done: (JSONObject,Boolean) -> Unit) {
    appContext = context.applicationContext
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

  fun timezoneChanged(context: Context) {
    publication.invalidate()
    refresh(context) { _, _ -> }
  }

  private fun refreshInternal(
    context: Context, force: Boolean, event: Boolean, done: (JSONObject,Boolean) -> Unit,
    loadingRetries: Int = 0,
  ) {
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
          StudyReader(app).readActivity(full)
        }.onFailure { Reporting.failure("ankidroid.read",it) }.getOrNull()
        val data = fresh ?: fallbackStudy(app, eventOnly, last)
        val kind = data.optString("kind")
        if (fresh == null && eventOnly && kind == "ready") {
          last = data
          notify(listeners, data, false)
          return@execute
        }
        val committed = kind != "ready" || (fresh != null && commit(app, data, ticket, eventOnly))
        if (kind == "loading" || !committed) {
          // Deck, reward or timezone changes can invalidate a read while it is running.
          if (loadingRetries < MAX_LOADING_RETRIES) {
            refreshInternal(app, full, eventOnly, { latest, success ->
              notify(listeners, latest, success)
            }, loadingRetries + 1)
          } else {
            val result = if (kind == "ready") JSONObject().put("kind","loading") else data
            notify(listeners, result, false)
          }
          return@execute
        }
        if (kind != "ready") last = data
        val success = runCatching { publish(app, data, ticket) }.getOrDefault(false) && fresh != null
        notify(listeners, data, success)
      } finally {
        lastReadAt = System.currentTimeMillis()
      }
    }
  }
  fun setExcluded(context: Context, ids: Set<String>) {
    publication.invalidate { context.storeExcludedDecks(ids) }
  }

  fun redraw(context: Context, change: () -> Unit = {}, done: (Boolean) -> Unit = {}) {
    appContext = context.applicationContext
    val ticket = publication.invalidate(change)
    val app = context.applicationContext
    worker.execute {
      val data = current()
      if (!publication.isCurrent(ticket)) done(true)
      else if (data.optString("kind") in REDRAW_READ_KINDS) {
        // A launcher resize can start this process before an activity or worker runs.
        refresh(app) { _, success -> done(success) }
      } else done(runCatching { publish(app, data, ticket) }.getOrDefault(false))
    }
  }

  private fun notify(listeners: List<(JSONObject, Boolean) -> Unit>, data: JSONObject, success: Boolean) {
    listeners.forEach { runCatching { it(data, success) } }
  }

  private fun commit(app: Context, data: JSONObject, ticket: Long, event: Boolean): Boolean =
    synchronized(publication) {
      if (!publication.isCurrent(ticket) || !currentReady(app, data)) return@synchronized false
      val policy = data.remove("policy") as? JSONObject ?: return@synchronized false
      last = data
      runCatching {
        app.settings.edit().putString("last-review-activity", policy.getString("snapshot"))
          .putLong("lastCheck", System.currentTimeMillis()).apply()
        val labels = app.widgetLabels()
        policy.optJSONObject("reward")?.let {
          Rewards(app).record(it, event, labels.getString("rewardToast"), labels.getString("cheers"), labels.getString("rewards"))
        }
      }.onFailure { Reporting.failure("ankidroid.save", it) }
      true
    }

  private fun publish(app: Context, data: JSONObject, ticket: Long): Boolean {
    var success = true
    for (id in app.manager.getAppWidgetIds(app.provider)) {
      if (!publication.isCurrent(ticket)) return false
      runCatching {
        val views = kotlinx.coroutines.runBlocking { app.widgetViews(app.manager.getAppWidgetOptions(id), data) }
        publication.submit(ticket) { app.manager.updateAppWidget(id, views) }
      }.onFailure { success = false; Reporting.failure("widget.publish",it) }
    }
    return success && publication.isCurrent(ticket)
  }
}

class AnkiStreakProvider: AppWidgetProvider() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_TIMEZONE_CHANGED -> {
        bumpZoneChanges(context)
        Study.timezoneChanged(context)
      }
      Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_LOCALE_CHANGED ->
        onUpdate(context, context.manager, context.manager.getAppWidgetIds(context.provider))
      else -> super.onReceive(context, intent)
    }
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
  if (scheduler.getPendingJob(717044)?.service?.className == "com.ankistreak.anime.UpdateJob") scheduler.cancel(717044)
  // Retire the beta.4 job without cancelling a WorkManager job that reused its ID.
  if (scheduler.getPendingJob(421)?.service?.className == "com.ankistreak.anime.RefreshJob") scheduler.cancel(421)
  WorkManager.getInstance(context).enqueueUniquePeriodicWork(
    "anki-streak-refresh", ExistingPeriodicWorkPolicy.KEEP,
    PeriodicWorkRequestBuilder<RefreshWorker>(REFRESH_INTERVAL_MINUTES, TimeUnit.MINUTES).build()
  )
}

class RefreshWorker(context: Context, params: WorkerParameters): CoroutineWorker(context,params) {
  override suspend fun doWork(): Result = suspendCancellableCoroutine { continuation ->
    Study.refresh(applicationContext) { _,success ->
      if (continuation.isActive) continuation.resume(if (success) Result.success() else Result.retry())
    }
  }
}
