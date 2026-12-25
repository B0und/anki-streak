package com.ankistreak.anime

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject

internal class WidgetTheme(
  val id: String,
  val happyPortrait: Int,
  val waitingPortrait: Int,
  val palette: String = id,
  val custom: JSONObject? = null,
) {
  companion object {
    val entries get() = widgetResources
    val default get() = entries.first { it.id == DEFAULT_THEME }
    fun fromId(id: String?): WidgetTheme = entries.firstOrNull { it.id == id } ?: default

    fun fromId(context: Context, id: String?): WidgetTheme {
      entries.firstOrNull { it.id == id }?.let { return it }
      if (id == null) return default
      val custom = CustomCharacters.find(context, id) ?: return default
      val bundled = entries.firstOrNull { it.id == custom.optString("palette") } ?: default
      return WidgetTheme(id, bundled.happyPortrait, bundled.waitingPortrait, bundled.id, custom)
    }

    fun selected(context: Context): WidgetTheme =
      fromId(context, preferences(context).safeString("theme"))

    fun preferences(context: Context) = context.getSharedPreferences("anki-streak-widget", Context.MODE_PRIVATE)
  }
}

internal fun reconcileLauncherIcon(context: Context, theme: WidgetTheme) {
  val packageName = context.packageName
  val manager = context.packageManager
  val active = WidgetTheme.fromId(theme.palette).id
  val default = WidgetTheme.default.id
  val settings = WidgetTheme.entries.mapNotNull { candidate ->
    val component = ComponentName(packageName, "$packageName.Launcher_${candidate.id}")
    val desired = candidate.id == active
    val state = if (desired) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED
    } else {
      PackageManager.COMPONENT_ENABLED_STATE_DISABLED
    }
    val current = manager.getComponentEnabledSetting(component)
    val enabled = current == PackageManager.COMPONENT_ENABLED_STATE_ENABLED ||
      (current == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && candidate.id == default)
    if (enabled == desired) null else component to state
  }
  if (settings.isEmpty()) return
  val flags = PackageManager.DONT_KILL_APP
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
    manager.setComponentEnabledSettings(settings.map { (component, state) ->
      PackageManager.ComponentEnabledSetting(component, state, flags)
    })
  } else {
    // Enable the replacement first so the launcher always has an entry.
    settings.sortedBy { (_, state) -> state }.forEach { (component, state) ->
      manager.setComponentEnabledSetting(component, state, flags)
    }
  }
}
