package com.ankistreak.anime

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.inputmethod.InputMethodManager

private const val ANKI_PACKAGE = "com.ichi2.anki"
private const val LEAVE_REFRESH_DELAY_MS = 500L
internal const val ACCESSIBILITY_STATE_CHANGED = "com.ankistreak.anime.ACCESSIBILITY_STATE_CHANGED"
private val TRANSIENT_PACKAGES = setOf(
  "android",
  "com.android.systemui",
  "com.android.keyguard",
  "com.android.permissioncontroller",
  "com.google.android.permissioncontroller",
)

internal fun Context.accessibilityServiceEnabled(): Boolean {
  val target = ComponentName(this, AnkiAccessibilityService::class.java)
  val manager = getSystemService(AccessibilityManager::class.java) ?: return false
  val enabled = runCatching {
    manager.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
  }.getOrDefault(emptyList())
  if (enabled.any { info ->
      val service = info.resolveInfo?.serviceInfo
      service != null && matchesComponent(service.packageName, service.name, target)
    }) return true
  return runCatching {
    if (Settings.Secure.getInt(contentResolver, Settings.Secure.ACCESSIBILITY_ENABLED, 1) == 0) return false
    val services = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
    services.split(':').any { entry ->
      val candidate = ComponentName.unflattenFromString(entry.trim()) ?: return@any false
      matchesComponent(candidate.packageName, candidate.className, target)
    }
  }.getOrDefault(false)
}

private fun matchesComponent(packageName: String, className: String, target: ComponentName): Boolean {
  if (packageName != target.packageName) return false
  val normalized = if (className.startsWith(".")) packageName + className else className
  return normalized == target.className
}

class AnkiAccessibilityService : AccessibilityService() {
  companion object {
    @Volatile
    var isConnected: Boolean = false
      private set
  }

  private val handler = Handler(Looper.getMainLooper())
  private var foregroundPackage: String? = null
  private var connected = false
  private var pendingLeave: Runnable? = null
  private var screenReceiverRegistered = false

  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == Intent.ACTION_SCREEN_OFF &&
        (foregroundPackage == ANKI_PACKAGE || foregroundPackage == null)) {
        scheduleLeaveRefresh()
      }
    }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    connected = true
    isConnected = true
    notifyStateChanged()
    foregroundPackage = null
    cancelPendingLeave()
    registerScreenReceiver()
    Study.refresh(this, event = true) { _, _ -> }
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (!connected || event?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val pkg = event.packageName?.toString()?.takeIf { it.isNotEmpty() } ?: return
    if (isTransient(pkg)) return
    val previous = foregroundPackage
    if (previous == pkg) return
    foregroundPackage = pkg
    if (pkg == ANKI_PACKAGE) {
      cancelPendingLeave()
      Study.refresh(this, event = true) { _, _ -> }
    } else if (previous == ANKI_PACKAGE || previous == null) {
      // An unknown initial foreground may be AnkiDroid left before the first observed window.
      scheduleLeaveRefresh()
    }
  }

  private fun isTransient(pkg: String): Boolean {
    if (pkg in TRANSIENT_PACKAGES) return true
    val input = getSystemService(InputMethodManager::class.java) ?: return false
    return runCatching { input.enabledInputMethodList.any { it.packageName == pkg } }.getOrDefault(false)
  }

  private fun scheduleLeaveRefresh() {
    if (!connected) return
    cancelPendingLeave()
    val refresh = Runnable {
      pendingLeave = null
      if (connected) Study.refresh(this, event = true) { _, _ -> }
    }
    pendingLeave = refresh
    handler.postDelayed(refresh, LEAVE_REFRESH_DELAY_MS)
  }

  private fun cancelPendingLeave() {
    pendingLeave?.let(handler::removeCallbacks)
    pendingLeave = null
  }

  private fun registerScreenReceiver() {
    if (screenReceiverRegistered) return
    val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
    runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        registerReceiver(screenReceiver, filter)
      }
      screenReceiverRegistered = true
    }.onFailure { Reporting.failure("accessibility.receiver", it) }
  }

  private fun notifyStateChanged() {
    runCatching {
      sendBroadcast(Intent(ACCESSIBILITY_STATE_CHANGED).setPackage(packageName))
    }
  }

  private fun cleanup() {
    connected = false
    if (isConnected) {
      isConnected = false
      notifyStateChanged()
    }
    foregroundPackage = null
    cancelPendingLeave()
    if (screenReceiverRegistered) {
      runCatching { unregisterReceiver(screenReceiver) }
      screenReceiverRegistered = false
    }
  }

  override fun onUnbind(intent: Intent?): Boolean {
    cleanup()
    return super.onUnbind(intent)
  }

  override fun onInterrupt() {}

  override fun onDestroy() {
    cleanup()
    super.onDestroy()
  }
}
