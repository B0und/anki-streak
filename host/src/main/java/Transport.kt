package com.ankistreak.anime

import android.content.res.AssetManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

private const val CONNECT_TIMEOUT = 10_000

internal fun httpConnection(url: String, method: String, readTimeout: Int): HttpURLConnection =
  (URL(url).openConnection() as HttpURLConnection).apply {
    instanceFollowRedirects = false
    useCaches = false
    connectTimeout = CONNECT_TIMEOUT
    this.readTimeout = readTimeout
    requestMethod = method
  }

/**
 * Fixed-origin, cancellable HTTP transport. Policy comes from src/transport.ts via packaged
 * transport.json; the host owns the origin, account token, cancellation and platform networking.
 * Credential exchange is never exposed as a client route.
 */
internal class Transport(assets: AssetManager, private val origin: String, private val session: Session) {
  private class Call(val job: Job) { @Volatile var connection: HttpURLConnection? = null }

  private val config = JSONObject(assets.open("transport.json").bufferedReader().use { it.readText() })
  private val requestIdPattern = Regex(config.getString("requestIdPattern"))
  private val sessionIdPattern = Regex(config.getString("sessionIdPattern"))
  private val maxBodyBytes = config.getInt("maxBodyBytes")
  private val exchangePath = config.getString("exchangePath")
  private val friendDelete = Regex(config.getString("friendDeletePattern"))
  private val routes = config.getJSONObject("routes")

  private fun auth(method: String, path: String): String? = when {
    routes.has("$method $path") -> routes.getString("$method $path")
    method == "DELETE" && friendDelete.matches(path) -> config.getString("friendDeleteAuth")
    else -> null
  }

  private fun reply(status: Int, body: String? = null) = JSONObject().put("status", status).put("body", body ?: JSONObject.NULL)

  /** Sends one restricted request. A cancelled coroutine disconnects its connection. */
  suspend fun request(value: Map<*, *>): JSONObject {
    val requestId = (value["requestId"] as? String)?.takeIf { requestIdPattern.matches(it) }
    val method = value["method"] as? String
    val path = value["path"] as? String
    if (requestId == null || method == null || path == null) return reply(400)
    val auth = auth(method, path)
    if (auth != "none" && auth != "session") return reply(400)
    val header = value["sessionId"]
    if (header != null && (header !is String || !sessionIdPattern.matches(header))) return reply(400)
    val body = value["body"]?.let { JSONObject.wrap(it).toString() }
    if (body != null && body.toByteArray().size > maxBodyBytes) return reply(400)
    return send(requestId, method, path, auth, header as? String, body)
  }

  /** Sends the pending Google token over the packaged exchange route. Only the native adapter calls it. */
  suspend fun exchange(nonce: String, token: String): JSONObject {
    if (auth("POST", exchangePath) != "exchange") error("Invalid transport policy")
    val body = JSONObject().put("nonce", nonce).put("token", token).toString()
    if (body.toByteArray().size > maxBodyBytes) error("Credential exchange body exceeds limit")
    return send("exchange-${UUID.randomUUID()}", "POST", exchangePath, "exchange", null, body)
  }

  private suspend fun send(
    requestId: String,
    method: String,
    path: String,
    auth: String,
    header: String?,
    body: String?,
  ): JSONObject {
    val credential = if (auth == "session") session.current ?: return reply(401) else null
    val job = currentCoroutineContext()[Job] ?: return reply(400)
    val call = Call(job)
    if (calls.putIfAbsent(requestId, call) != null) return reply(400)
    try {
      return withContext(Dispatchers.IO) {
        val poll = method == "GET" && path == config.getString("pollPath")
        val connection = httpConnection(
          origin + path,
          method,
          if (poll) config.getInt("pollTimeoutMs") else config.getInt("readTimeoutMs"),
        ).apply {
          setRequestProperty("Accept", "application/json")
          if (poll) {
            setRequestProperty("Cache-Control", "no-store")
            setRequestProperty("Pragma", "no-cache")
          }
        }
        call.connection = connection
        try {
          job.ensureActive()
          if (credential != null) connection.setRequestProperty("Authorization", "Bearer " + session.read(credential))
          header?.let { connection.setRequestProperty(config.getString("sessionHeader"), it) }
          if (body != null) write(connection, body)
          job.ensureActive()
          val status = connection.responseCode
          if (status == 401 && credential != null) session.clear(credential)
          reply(status, read(connection, status))
        } finally {
          connection.disconnect()
        }
      }
    } finally {
      calls.remove(requestId, call)
    }
  }

  private fun write(connection: HttpURLConnection, body: String) {
    connection.doOutput = true
    connection.setRequestProperty("Content-Type", "application/json")
    connection.outputStream.use { it.write(body.toByteArray()) }
  }

  private fun read(connection: HttpURLConnection, status: Int): String? {
    val stream = if (status in 200..299) connection.inputStream else connection.errorStream
    return stream?.bufferedReader()?.use { it.readText() }?.takeIf { it.isNotBlank() }
  }

  companion object {
    private val calls = ConcurrentHashMap<String, Call>()

    /** Ends an in-flight request and closes its connection. Safe from any thread. */
    suspend fun cancel(requestId: String) {
      val call = calls.remove(requestId) ?: return
      call.job.cancel()
      withContext(Dispatchers.IO) { runCatching { call.connection?.disconnect() } }
    }
  }
}
