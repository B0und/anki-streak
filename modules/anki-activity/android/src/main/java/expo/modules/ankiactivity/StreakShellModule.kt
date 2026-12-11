package expo.modules.ankiactivity

import android.annotation.SuppressLint
import android.content.Context
import android.util.Log
import android.graphics.Typeface
import android.util.TypedValue
import android.view.Gravity
import android.widget.Button
import android.widget.ImageView
import androidx.core.content.res.ResourcesCompat
import com.google.android.gms.base.R as GoogleResources
import com.longbridge.nsh.NshComponent
import com.longbridge.nsh.NshComponentContext
import com.longbridge.nsh.NshView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import expo.modules.widgets.WidgetPreviewView
import org.json.JSONObject

class StreakShellModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("StreakShell")
    View(StreakShellView::class) {
      Events("onAction")
      Prop("model") { view: StreakShellView, json: String -> view.updateModel(json) }
    }
  }
}

class StreakShellView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onAction by EventDispatcher<Map<String, Any?>>()
  private var shell: NshView? = null
  private var connected = false
  private var model: JSONObject? = null

  fun updateModel(json: String) {
    model = JSONObject(json)
    if (connected) shell?.send("model", model)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    val view = NshView(appContext.currentActivity ?: context)
    shell = view
    view.setErrorListener { Log.e("StreakShell", it) }
    view.handle("connect") { _, reply ->
      connected = true
      reply.resolve(model)
    }
    view.handle("action") { data, reply ->
      val values = data as? Map<*, *>
      val id = values?.get("id") as? String
      if (id == null) {
        reply.reject("Missing action ID")
      } else {
        onAction(mapOf("id" to id, "value" to values["value"]))
        reply.resolve(null)
      }
    }
    view.registerComponent("streak.portrait") { Portrait(it.context) }
    view.registerComponent("streak.googleSignIn") { GoogleSignIn(it) }
    view.registerComponent("streak.widget") { Widget(it.context, appContext) }
    addView(view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    view.loadAssetBundle("nsh")
  }

  override fun onDetachedFromWindow() {
    connected = false
    shell?.let {
      it.destroy()
      removeView(it)
    }
    shell = null
    super.onDetachedFromWindow()
  }
}

private class Portrait(context: Context) : NshComponent {
  private val image = ImageView(context).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
  override fun view() = image

  // The selected portrait name comes from WidgetTheme and is also used by Glance.
  @SuppressLint("DiscouragedApi")
  override fun setProp(name: String, value: Any?) {
    if (name != "drawable") return
    val context = image.context
    val id = (value as? String)?.let { image.resources.getIdentifier(it, "drawable", context.packageName) } ?: 0
    image.setImageResource(id)
  }
}

private class Widget(context: Context, appContext: AppContext) : NshComponent {
  private val preview = WidgetPreviewView(context, appContext).apply { widgetName = "AnkiStreak" }
  override fun view() = preview

  override fun setProp(name: String, value: Any?) {
    if (name != "data") return
    val props = value as? Map<*, *> ?: return
    preview.sampleProps = props["snapshot"] as? String ?: return
    preview.widthDp = (props["width"] as? Number)?.toFloat() ?: return
    preview.heightDp = (props["height"] as? Number)?.toFloat() ?: return
    preview.previewMood = props["mood"] as? String ?: return
    preview.render()
  }
}

private class GoogleSignIn(component: NshComponentContext) : NshComponent {
  private val button = Button(component.context, null, android.R.attr.buttonStyle).apply {
    isAllCaps = false
    transformationMethod = null
    typeface = Typeface.DEFAULT_BOLD
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
    stateListAnimator = null
    elevation = 0f
    gravity = Gravity.CENTER
    text = resources.getString(GoogleResources.string.common_signin_button_text)
    setOnClickListener { component.emit("tap", null) }
  }

  override fun view() = button

  override fun setProp(name: String, value: Any?) {
    when (name) {
      "label" -> button.contentDescription = value as? String
      "disabled" -> button.isEnabled = value != true
      "dark" -> {
        val dark = value == true
        val background = if (dark) GoogleResources.drawable.common_google_signin_btn_text_dark
          else GoogleResources.drawable.common_google_signin_btn_text_light
        val text = if (dark) GoogleResources.color.common_google_signin_btn_text_dark
          else GoogleResources.color.common_google_signin_btn_text_light
        button.setBackgroundResource(background)
        ResourcesCompat.getColorStateList(button.resources, text, button.context.theme)?.let(button::setTextColor)
      }
    }
  }
}
