package com.ankistreak.anime
import android.widget.ImageView
import android.content.Context
import com.longbridge.nsh.NshComponent

class Portrait(context: Context) : NshComponent {
  private val appContext = context.applicationContext
  private val image = ImageView(context).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
  private val customDrawable = Regex("^custom-([a-f0-9]{32})_(happy|waiting)$")
  override fun view() = image

  override fun setProp(name: String, value: Any?) {
    if (name != "drawable") return
    val drawable = value as? String ?: return
    val custom = customDrawable.matchEntire(drawable)
    if (custom != null) {
      val id = "custom-${custom.groupValues[1]}"
      val happy = custom.groupValues[2] == "happy"
      val bitmap = CustomCharacters.portrait(appContext, id, happy)
      if (bitmap != null) {
        image.setImageBitmap(bitmap)
      } else {
        val bundled = WidgetTheme.fromId(CustomCharacters.find(appContext, id)?.optString("palette"))
        image.setImageResource(if (happy) bundled.happyPortrait else bundled.waitingPortrait)
      }
      return
    }
    val id = WidgetTheme.entries.flatMap { listOf(it.happyPortrait, it.waitingPortrait) }
      .firstOrNull { image.resources.getResourceEntryName(it) == drawable } ?: 0
    image.setImageResource(id)
  }
}
