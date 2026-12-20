package com.ankistreak.anime

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build

internal class WidgetTheme(
  val id: String,
  val happyPortrait: Int,
  val waitingPortrait: Int,
  val palette: String = id,
) {
  companion object {
    private val customId = Regex("^custom-[a-f0-9]{32}$")
    val entries get() = widgetResources
    val default get() = entries.first { it.id == "miku" }
    fun fromId(id: String?): WidgetTheme = entries.firstOrNull { it.id == id } ?: default

    fun fromId(context: Context, id: String?): WidgetTheme {
      entries.firstOrNull { it.id == id }?.let { return it }
      if (id == null || !customId.matches(id)) return default
      val custom = CustomCharacters.find(context, id) ?: return default
      val bundled = entries.firstOrNull { it.id == custom.optString("palette") } ?: default
      return WidgetTheme(id, bundled.happyPortrait, bundled.waitingPortrait, bundled.id)
    }

    fun selected(context: Context): WidgetTheme =
      fromId(context, preferences(context).getString("theme", null))

    fun preferences(context: Context) = context.getSharedPreferences("anki-streak-widget", Context.MODE_PRIVATE)
  }
}

internal fun reconcileLauncherIcon(context: Context, theme: WidgetTheme) {
  val packageName = context.packageName
  val manager = context.packageManager
  val active = WidgetTheme.fromId(theme.palette)
  val settings = WidgetTheme.entries.mapNotNull { candidate ->
    val component = ComponentName(packageName, "$packageName.Launcher_${candidate.id}")
    val state = if (candidate == active) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED
    } else {
      PackageManager.COMPONENT_ENABLED_STATE_DISABLED
    }
    val current = manager.getComponentEnabledSetting(component)
    val enabled = when (current) {
      PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> candidate == WidgetTheme.default
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
      else -> false
    }
    if (enabled == (candidate == active)) null else component to state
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
