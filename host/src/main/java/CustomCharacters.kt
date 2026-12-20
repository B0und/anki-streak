package com.ankistreak.anime

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.EmptyCoroutineContext

internal object CustomCharacters {
  private val sessionPattern = Regex("^[A-Za-z0-9_-]{1,128}$")
  private val assetPattern = Regex("^[A-Za-z0-9_-]{32}$")
  private val transferPattern = Regex("^[A-Za-z0-9_-]{43}$")
  private val idPattern = Regex("^custom-[a-f0-9]{32}$")
  private val images = LruCache<String, Bitmap>(6)
  private val widgetImages = LruCache<String, Bitmap>(2)
  private val active = ConcurrentHashMap<String, HttpURLConnection>()
  private val metadata = ConcurrentHashMap<String, JSONObject>()

  fun validSession(session: String) = sessionPattern.matches(session)

  private fun root(context: Context) = File(context.noBackupFilesDir, "characters")
  private fun staging(context: Context, session: String): File {
    require(sessionPattern.matches(session))
    return File(root(context), ".staging/$session")
  }

  fun find(context: Context, id: String): JSONObject? {
    if (!idPattern.matches(id)) return null
    return metadata[id] ?: runCatching {
      val dir = File(root(context), id)
      val item = JSONObject(File(dir, "info.json").readText())
      require(item.getString("id") == id && File(dir, "waiting").isFile && File(dir, "happy").isFile)
      metadata.putIfAbsent(id, item)
      item
    }.getOrNull()
  }

  fun list(context: Context): JSONArray {
    val items = root(context).listFiles().orEmpty().filter { idPattern.matches(it.name) }
    return JSONArray(items.sortedByDescending { it.lastModified() }.mapNotNull { find(context, it.name) })
  }

  fun portrait(context: Context, id: String, happy: Boolean): Bitmap? {
    if (find(context, id) == null) return null
    val path = "$id/" + if (happy) "happy" else "waiting"
    return images.get(path) ?: BitmapFactory.decodeFile(File(root(context), path).path)?.also { images.put(path, it) }
  }

  suspend fun widgetPortrait(context: Context, id: String, happy: Boolean): Bitmap? =
    withContext(Dispatchers.IO) {
      val key = "$id:$happy"
      widgetImages.get(key) ?: portrait(context, id, happy)?.let { image ->
        // A launcher can request multiple sizes in one RemoteViews transaction.
        val scale = minOf(1.0, 192.0 / maxOf(image.width, image.height))
        Bitmap.createScaledBitmap(image, (image.width * scale).toInt().coerceAtLeast(1),
          (image.height * scale).toInt().coerceAtLeast(1), true).also { widgetImages.put(key, it) }
      }
    }

  fun clear(context: Context, session: String?) {
    Dispatchers.IO.dispatch(EmptyCoroutineContext) {
      runCatching {
        if (session == null) File(root(context), ".staging").deleteRecursively()
        else {
          runCatching { active.remove(session)?.disconnect() }
          staging(context, session).deleteRecursively()
        }
      }.onFailure { Reporting.failure("portrait.cleanup", it) }
    }
  }

  private suspend fun transfer(session: String, token: String, valid: () -> Boolean, png: ByteArray? = null) =
    withContext(Dispatchers.IO) {
      require(transferPattern.matches(token) && valid())
      val connection = URL("$serviceOrigin/v1/transfer/$token").openConnection() as HttpURLConnection
      check(active.putIfAbsent(session, connection) == null)
      try {
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 10_000
        connection.readTimeout = PORTRAIT_TRANSFER_MS
        connection.setRequestProperty("Accept-Encoding", "identity")
        check(valid())
        if (png != null) {
          require(png.size in 1..PREVIEW_BYTES)
          connection.requestMethod = "PUT"
          connection.setRequestProperty("Content-Type", "image/png")
          connection.doOutput = true
          connection.setFixedLengthStreamingMode(png.size)
          connection.outputStream.use { it.write(png) }
        }
        check(connection.responseCode in 200..299 && valid())
        val bytes = ByteArrayOutputStream()
        if (png == null) {
          require(connection.contentLengthLong <= PORTRAIT_BYTES)
          connection.inputStream.use { input ->
            val chunk = ByteArray(16384)
            while (true) {
              val size = input.read(chunk)
              if (size == -1) break
              check(valid() && bytes.size() + size <= PORTRAIT_BYTES)
              bytes.write(chunk, 0, size)
            }
          }
        }
        bytes.toByteArray()
      } finally {
        active.remove(session, connection)
        connection.disconnect()
      }
    }

  suspend fun sendPreview(session: String, uploadToken: String, png: ByteArray, valid: () -> Boolean) {
    transfer(session, uploadToken, valid, png)
  }

  suspend fun stage(context: Context, session: String, asset: String, downloadToken: String, valid: () -> Boolean) {
    require(assetPattern.matches(asset))
    val bytes = transfer(session, downloadToken, valid)
    withContext(Dispatchers.IO) {
      val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
      require(options.outMimeType in setOf("image/png", "image/jpeg", "image/webp"))
      require(options.outWidth in PORTRAIT_MIN_EDGE..PORTRAIT_MAX_EDGE && options.outHeight in PORTRAIT_MIN_EDGE..PORTRAIT_MAX_EDGE)
      val longest = maxOf(options.outWidth, options.outHeight)
      val scale = minOf(1.0, PORTRAIT_STORED_EDGE.toDouble() / longest)
      options.inJustDecodeBounds = false
      while (longest / options.inSampleSize.coerceAtLeast(1) > PORTRAIT_STORED_EDGE * 2) {
        options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
      }
      check(valid())
      val width = (options.outWidth * scale).toInt().coerceAtLeast(1)
      val height = (options.outHeight * scale).toInt().coerceAtLeast(1)
      val original = requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options))
      val image = Bitmap.createScaledBitmap(original, width, height, true)
      if (original !== image) original.recycle()
      val dir = staging(context, session)
      val target = File(dir, asset)
      try {
        check(valid() && (dir.mkdirs() || dir.isDirectory))
        target.outputStream().use { check(image.compress(Bitmap.CompressFormat.PNG, 100, it)) }
        check(valid())
      } finally {
        image.recycle()
        if (!valid()) target.delete()
      }
    }
  }

  suspend fun create(context: Context, session: String, name: String, palette: String,
    waiting: String, happy: String?, valid: () -> Boolean): JSONObject = withContext(Dispatchers.IO) {
    require(name.isNotBlank() && name.length <= CHARACTER_NAME_LIMIT && WidgetTheme.entries.any { it.id == palette })
    val id = "custom-" + UUID.randomUUID().toString().replace("-", "")
    val dir = staging(context, session)
    val pending = File(dir, id)
    check(valid() && pending.mkdir())
    fun copy(asset: String, mood: String): Double {
      require(assetPattern.matches(asset))
      val image = File(dir, asset).copyTo(File(pending, mood))
      val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(image.path, options)
      require(options.outWidth in 1..PORTRAIT_STORED_EDGE && options.outHeight in 1..PORTRAIT_STORED_EDGE)
      return options.outWidth.toDouble() / options.outHeight
    }
    try {
      val item = JSONObject().put("id", id).put("name", name).put("palette", palette)
        .put("waitingAspect", copy(waiting, "waiting")).put("happyAspect", copy(happy ?: waiting, "happy"))
      File(pending, "info.json").writeText(item.toString())
      withContext(Dispatchers.Main.immediate) {
        check(list(context).length() < CHARACTER_LIMIT && valid())
        check(pending.renameTo(File(root(context), id)))
      }
      File(dir, waiting).delete()
      if (happy != null) File(dir, happy).delete()
      item
    } finally { pending.deleteRecursively() }
  }
}
