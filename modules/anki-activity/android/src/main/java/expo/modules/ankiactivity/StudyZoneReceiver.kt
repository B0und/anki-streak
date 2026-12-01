package expo.modules.ankiactivity

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class StudyZoneReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_TIMEZONE_CHANGED) return
    val preferences = studyZonePreferences(context)
    preferences.edit()
      .putLong("changes", preferences.getLong("changes", 0) + 1)
      .putLong("changedAt", System.currentTimeMillis())
      .apply()
  }
}

internal fun studyZonePreferences(context: Context) =
  context.getSharedPreferences("anki-streak-study-zone", Context.MODE_PRIVATE)
