package com.ankistreak.anime

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.inputmethod.InputMethodManager
import androidx.core.content.ContextCompat

internal const val ACCESSIBILITY_STATE_CHANGED = "com.ankistreak.anime.ACCESSIBILITY_STATE_CHANGED"

internal fun Context.accessibilityServiceEnabled(): Boolean {
  val target = ComponentName(this, AnkiAccessibilityService::class.java)
  val manager = getSystemService(AccessibilityManager::class.java) ?: return false
  val enabled = runCatching {
    manager.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
  }.getOrDefault(emptyList())
  if (enabled.any { info ->
      val service = info.resolveInfo?.serviceInfo
      service != null && ComponentName.createRelative(service.packageName, service.name) == target
    }) return true
  return runCatching {
    if (Settings.Secure.getInt(contentResolver, Settings.Secure.ACCESSIBILITY_ENABLED, 1) == 0) return false
    val services = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
    services.split(':').any { ComponentName.unflattenFromString(it.trim()) == target }
  }.getOrDefault(false)
}

class AnkiAccessibilityService : AccessibilityService() {
  companion object {
    @Volatile
    var isConnected: Boolean = false
      private set
  }

  private val handler = Handler(Looper.getMainLooper())
  private var foregroundPackage: String? = null

  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == Intent.ACTION_SCREEN_OFF && foregroundPackage in LEAVE_FROM_FOREGROUND) {
        scheduleLeaveRefresh()
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    runCatching {
      ContextCompat.registerReceiver(
        this,
        screenReceiver,
        IntentFilter(Intent.ACTION_SCREEN_OFF),
        ContextCompat.RECEIVER_NOT_EXPORTED,
      )
    }.onFailure { Reporting.failure("accessibility.receiver", it) }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    isConnected = true
    notifyStateChanged()
    foregroundPackage = null
    cancelLeaveRefresh()
    Study.refresh(this, trigger = Study.Trigger.RECONNECT) { _, _ -> }
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (!isConnected || event?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val pkg = event.packageName?.toString()?.takeIf { it.isNotEmpty() } ?: return
    if (isTransient(pkg)) return
    val previous = foregroundPackage
    if (previous == pkg) return
    foregroundPackage = pkg
    if (pkg == ANKI_PACKAGE) {
      cancelLeaveRefresh()
      refresh()
    } else if (previous in LEAVE_FROM_FOREGROUND) {
      scheduleLeaveRefresh()
    }
  }

  private fun isTransient(pkg: String): Boolean =
    pkg in TRANSIENT_PACKAGES || runCatching {
      getSystemService(InputMethodManager::class.java)?.enabledInputMethodList?.any { it.packageName == pkg } == true
    }.getOrDefault(false)

  private fun scheduleLeaveRefresh() {
    if (!isConnected) return
    cancelLeaveRefresh()
    handler.postDelayed({ if (isConnected) refresh() }, LEAVE_REFRESH_DELAY_MS)
  }

  private fun cancelLeaveRefresh() = handler.removeCallbacksAndMessages(null)

  private fun refresh() {
    Study.refresh(this, trigger = Study.Trigger.ANKI) { _, _ -> }
  }

  private fun notifyStateChanged() {
    runCatching {
      sendBroadcast(Intent(ACCESSIBILITY_STATE_CHANGED).setPackage(packageName))
    }
  }

  private fun cleanup() {
    if (isConnected) {
      isConnected = false
      notifyStateChanged()
    }
    foregroundPackage = null
    cancelLeaveRefresh()
  }

  override fun onUnbind(intent: Intent?): Boolean {
    cleanup()
    return super.onUnbind(intent)
  }

  override fun onInterrupt() {}

  override fun onDestroy() {
    cleanup()
    runCatching { unregisterReceiver(screenReceiver) }
    super.onDestroy()
  }
}
