package com.ankistreak.anime

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Resources
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.json.JSONObject

private const val CHANNEL_ID = "study-milestones"
private const val CELEBRATION_NOTIFICATION = 41
private val milestoneLock = Any()

class Rewards(private val context: Context) {
  // Applies the study policy's reward-day decision without recomputing eligibility.
  fun record(decision: JSONObject, title: String, body: String, channel: String) {
    val day = decision.getString("day")
    synchronized(milestoneLock) {
      if (decision.optBoolean("animate") && preferences.getString("lastCelebrationDay", null) != day) {
        preferences.edit().putString("lastCelebrationDay", day).putString("pendingCelebration", day).apply()
      }
      if (decision.optBoolean("notification") && preferences.getString("lastNotificationDay", null) != day &&
        postNotificationIfAllowed(title, body, channel)) {
        preferences.edit().putString("lastNotificationDay", day).apply()
      }
    }
  }

  fun shouldOnboard(): Boolean {
    onboardDecision?.takeIf { it.first == onboardState(context) }?.let { return it.second }
    // Replays the last policy decision until a preference change reaches a new study read.
    when (preferences.getString("onboarding", null)) {
      "complete" -> return false
      "started" -> return true
    }
    // The flags overload requires Android 13. Anki Streak runs on Android 8 and later.
    @Suppress("DEPRECATION")
    val app = context.packageManager.getPackageInfo(context.packageName, 0)
    return app.lastUpdateTime <= app.firstInstallTime
  }

  fun openSettings() {
    val channelBlocked = notifications.areNotificationsEnabled() && notifications.getNotificationChannel(CHANNEL_ID)?.importance == NotificationManager.IMPORTANCE_NONE
    val intent = if (channelBlocked) Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID,CHANNEL_ID)
      else Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
    context.startActivity(intent.putExtra(Settings.EXTRA_APP_PACKAGE,context.packageName))
  }

  fun canPostMilestone(): Boolean =
    notifications.areNotificationsEnabled() &&
      (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
        notifications.getNotificationChannel(CHANNEL_ID)?.importance != NotificationManager.IMPORTANCE_NONE

  private fun postNotificationIfAllowed(title: String, body: String, channel: String): Boolean {
    if (!canPostMilestone()) return false
    val open = Intent(Intent.ACTION_VIEW, Uri.parse("ankistreak://celebration")).setClassName(context.packageName, "${context.packageName}.MainActivity")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    val tap = PendingIntent.getActivity(context, CELEBRATION_NOTIFICATION, open, PendingIntent.FLAG_IMMUTABLE)
    notifications.createNotificationChannel(NotificationChannel(CHANNEL_ID, channel, NotificationManager.IMPORTANCE_DEFAULT))
    if (!canPostMilestone()) return false
    val builder = Notification.Builder(context, CHANNEL_ID)
    notifications.notify(
      CELEBRATION_NOTIFICATION,
      builder.setSmallIcon(android.R.drawable.star_on)
        .setLargeIcon(Icon.createWithResource(context, WidgetTheme.selected(context).happyPortrait))
        .setContentTitle(title).setContentText(body)
        .setContentIntent(tap).setAutoCancel(true).build()
    )
    return true
  }

  private val preferences get() = context.getSharedPreferences("anki-streak-settings", Context.MODE_PRIVATE)
  private val notifications get() = context.getSystemService(NotificationManager::class.java)

  companion object {
    @Volatile private var onboardDecision: Pair<String, Boolean>? = null

    fun rememberOnboard(context: Context, value: Boolean) {
      onboardDecision = onboardState(context) to value
    }

    private fun onboardState(context: Context): String {
      @Suppress("DEPRECATION")
      val app = context.packageManager.getPackageInfo(context.packageName, 0)
      val onboarding = context.getSharedPreferences("anki-streak-settings", Context.MODE_PRIVATE)
        .getString("onboarding", null)
      return "$onboarding|${app.firstInstallTime}|${app.lastUpdateTime}"
    }
  }
}
