package com.ankistreak.anime
import android.widget.ImageView
import android.content.Context
import com.longbridge.nsh.NshComponent

class Portrait(context: Context) : NshComponent {
  private val image = ImageView(context).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
  override fun view() = image

  override fun setProp(name: String, value: Any?) {
    if (name != "drawable") return
    val id = WidgetTheme.entries.flatMap { listOf(it.happyPortrait, it.waitingPortrait) }
      .firstOrNull { image.resources.getResourceEntryName(it) == value } ?: 0
    image.setImageResource(id)
  }
}
