package com.ankistreak.anime

import android.appwidget.AppWidgetManager.*
import android.content.Context
import android.graphics.*
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.RemoteViews
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.core.os.BundleCompat
import androidx.glance.appwidget.ExperimentalGlanceRemoteViewsApi
import androidx.glance.appwidget.GlanceRemoteViews
import com.longbridge.nsh.NshComponent
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.math.*

private fun Bundle.sizes(): List<SizeF> {
  if (Build.VERSION.SDK_INT >= 31) {
    val exact = BundleCompat.getParcelableArrayList(this, OPTION_APPWIDGET_SIZES, SizeF::class.java)
      ?.filter { it.width > 0 && it.height > 0 }?.distinct()
    if (!exact.isNullOrEmpty()) return exact
  }
  val w = getInt(OPTION_APPWIDGET_MIN_WIDTH)
  val h = getInt(OPTION_APPWIDGET_MAX_HEIGHT)
  val landscapeW = getInt(OPTION_APPWIDGET_MAX_WIDTH)
  val landscapeH = getInt(OPTION_APPWIDGET_MIN_HEIGHT)
  return listOf(SizeF(w.toFloat(),h.toFloat()),SizeF(landscapeW.toFloat(),landscapeH.toFloat()))
    .filter { it.width > 0 && it.height > 0 }.distinct()
}

internal fun Context.pinnedSizes(): JSONArray {
  val sizes = JSONArray()
  for (id in manager.getAppWidgetIds(provider).sortedDescending()) {
    val options = manager.getAppWidgetOptions(id)
    val size = options.sizes().minByOrNull {
      abs(it.width-options.getInt(OPTION_APPWIDGET_MIN_WIDTH))+abs(it.height-options.getInt(OPTION_APPWIDGET_MAX_HEIGHT))
    } ?: continue
    sizes.put(JSONObject().put("width",size.width).put("height",size.height)
      .put("size",sizeClass(size.width,size.height)).put("id",id))
  }
  return sizes
}

internal fun Context.layoutFor(size: String): String {
  val options = widgetLayouts.getValue(size)
  return listOf("layout-$size","layout").mapNotNull { settings.getString(it,null) }
    .firstOrNull { it in options } ?: DEFAULT_LAYOUT
}

private object Catalog {
  private var catalog: JSONObject? = null
  @Synchronized fun load(context: Context) = catalog ?: context.assets.open("widgets.json")
    .bufferedReader().use { JSONObject(it.readText()) }.also { catalog = it }
}
internal fun Context.widgetLabels() = Catalog.load(this).getJSONObject(if (ru()) "ru" else "en")

private fun Context.themePalette(theme: WidgetTheme): JSONObject {
  val themes = Catalog.load(this).getJSONObject("themes")
  val bundled = themes.getJSONObject(theme.palette)
  if (theme.id == theme.palette) return bundled
  val custom = CustomCharacters.find(this, theme.id) ?: return bundled
  val aspect = JSONObject(bundled.getJSONObject("aspect").toString())
  for ((key, field) in listOf("waiting" to "waitingAspect", "happy" to "happyAspect")) {
    val value = custom.optDouble(field)
    if (value.isFinite() && value > 0) aspect.put(key, value)
  }
  return JSONObject(bundled.toString()).put("aspect", aspect)
}

@OptIn(ExperimentalGlanceRemoteViewsApi::class)
private suspend fun Context.composeCard(size: SizeF, data: JSONObject, sample: Map<*,*>? = null): RemoteViews {
  val theme = if (sample == null) WidgetTheme.selected(this) else WidgetTheme.fromId(this, sample["theme"] as? String)
  val happy = sample?.get("happy") as? Boolean ?: (data.optInt("today") > 0)
  val layout = sample?.get("layout") as? String ?: layoutFor(sizeClass(size.width,size.height))
  val opacity = sample?.get("opacity")?.toString()?.toIntOrNull() ?: widgetPrefs.getInt("backgroundTransparency",0)
  fun target(key: String, fallback: Int) = (sample?.get(key) as? String ?: settings.getString(key,null))?.toIntOrNull()?.takeIf { it in 1..9999 } ?: fallback
  val palette = themePalette(theme)
  val portrait = if (theme.id != theme.palette) CustomCharacters.portrait(this, theme.id, happy) else null
  val card = WidgetCard(size.width,size.height,layout,data,palette,
    sample?.get("language")?.let { Catalog.load(this).getJSONObject(it.toString()) } ?: widgetLabels(),happy,opacity.coerceIn(0,100),target("reviewTarget",DEFAULT_REVIEW_GOAL),target("newTarget",DEFAULT_NEW_GOAL))
  return GlanceRemoteViews().compose(this, DpSize(size.width.dp,size.height.dp)) {
    card.content(if (happy) theme.happyPortrait else theme.waitingPortrait, sample != null, portrait)
  }.remoteViews
}

internal suspend fun Context.widgetViews(options: Bundle, data: JSONObject): RemoteViews {
  val sizes = options.sizes().ifEmpty { listOf(SizeF(360f,97f)) }
  if (sizes.size == 1) return composeCard(sizes.first(),data)
  if (Build.VERSION.SDK_INT >= 31) return RemoteViews(sizes.associateWith { composeCard(it,data) })
  return RemoteViews(composeCard(sizes.last(),data),composeCard(sizes.first(),data))
}

internal class Preview(private val context: Context): NshComponent {
  private val image = ImageView(context).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
  private var render: Job? = null
  private var sample: Map<*,*>? = null
  init {
    image.addOnAttachStateChangeListener(object: View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(view: View) { sample?.let { show(it) } }
      override fun onViewDetachedFromWindow(view: View) { render?.cancel() }
    })
  }
  override fun view() = image
  override fun setProp(name: String, value: Any?) {
    sample = value as? Map<*,*> ?: return
    if (image.isAttachedToWindow) show(value)
  }
  private fun show(props: Map<*,*>) {
    render?.cancel()
    val app = context.applicationContext
    val size = SizeF((props["width"] as Number).toFloat(),(props["height"] as Number).toFloat())
    val data = JSONObject(props["activity"] as? Map<*,*> ?: emptyMap<String,Any>())
    render = CoroutineScope(Dispatchers.Main.immediate).launch {
      try {
        image.setImageBitmap(app.drawCard(size,data,props))
      } catch (cancelled: CancellationException) { throw cancelled }
      catch (error: Exception) { Reporting.failure("widget.preview",error) }
    }
  }
}

private suspend fun Context.drawCard(size: SizeF, data: JSONObject, sample: Map<*,*>?): Bitmap {
  val app = applicationContext
  val density = app.resources.displayMetrics.density
  val w = (size.width*density).roundToInt().coerceAtLeast(1)
  val h = (size.height*density).roundToInt().coerceAtLeast(1)
  val views = app.composeCard(size,data,sample)
  currentCoroutineContext().ensureActive()
  val preview = views.apply(app,FrameLayout(app))
  preview.measure(View.MeasureSpec.makeMeasureSpec(w,View.MeasureSpec.EXACTLY),
    View.MeasureSpec.makeMeasureSpec(h,View.MeasureSpec.EXACTLY))
  preview.layout(0,0,w,h)
  val bitmap = Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888)
  val canvas = Canvas(bitmap)
  val background = preview.findViewById<View>(android.R.id.background)
  if (background?.clipToOutline == true) {
    val outline = Outline()
    background.outlineProvider?.getOutline(background,outline)
    val bounds = Rect()
    if (outline.getRect(bounds)) {
      if (preview is ViewGroup && background !== preview) preview.offsetDescendantRectToMyCoords(background,bounds)
      canvas.clipPath(Path().apply { addRoundRect(RectF(bounds),outline.radius,outline.radius,Path.Direction.CW) })
    }
  }
  preview.draw(canvas)
  return bitmap
}

private const val AGENT_PREVIEW_WIDTH = 360f
private const val AGENT_PREVIEW_HEIGHT = 120f
private const val AGENT_PREVIEW_MAX_BYTES = 1 shl 20

private fun syntheticActivity(): JSONObject {
  val counts = JSONArray()
  repeat(HISTORY_DAYS) { index -> counts.put(if (index == HISTORY_DAYS - 1) 12 else 8 + index % 5) }
  return JSONObject()
    .put("kind", "ready")
    .put("today", 12)
    .put("newToday", 3)
    .put("dueReviews", 0)
    .put("streak", 5)
    .put("queueCleared", true)
    .put("dailyReviewed", 12)
    .put("dailyLearned", 3)
    .put("history", JSONObject().put("counts", counts).put("todayRow", 5))
}

private fun encodePreviewPng(source: Bitmap): ByteArray {
  var bitmap = source
  while (true) {
    val output = ByteArrayOutputStream()
    check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
    val bytes = output.toByteArray()
    if (bytes.size <= AGENT_PREVIEW_MAX_BYTES || (bitmap.width <= 1 && bitmap.height <= 1)) return bytes
    val scaled = Bitmap.createScaledBitmap(bitmap, max(1, bitmap.width / 2), max(1, bitmap.height / 2), true)
    if (scaled !== bitmap) bitmap.recycle()
    bitmap = scaled
  }
}

internal suspend fun Context.renderAgentPreview(theme: String, transparency: Int, happy: Boolean): ByteArray {
  val app = applicationContext
  val size = SizeF(AGENT_PREVIEW_WIDTH, AGENT_PREVIEW_HEIGHT)
  val sample = mapOf(
    "width" to size.width,
    "height" to size.height,
    "theme" to theme,
    "happy" to happy,
    "layout" to DEFAULT_LAYOUT,
    "opacity" to transparency.coerceIn(0, 100),
    "reviewTarget" to DEFAULT_REVIEW_GOAL.toString(),
    "newTarget" to DEFAULT_NEW_GOAL.toString(),
  )
  val bitmap = withContext(Dispatchers.Main.immediate) {
    app.drawCard(size, syntheticActivity(), sample)
  }
  return withContext(Dispatchers.Default) { encodePreviewPng(bitmap) }
}
