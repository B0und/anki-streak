package com.ankistreak.anime

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/**
 * Cancellable, fixed-origin HTTP transport for the shared TypeScript client and Agent mode.
 *
 * The client picks a method, route and bounded JSON body. The host owns the origin, the account
 * token, timeouts, response status and cancellation. Credential exchange stays outside the
 * route table.
 */
internal class Transport(private val origin: String, private val session: Session) {
  private class Allowed(val method: String, val anonymous: Boolean = false)
  private class Call(val job: Job) {
    @Volatile var connection: HttpURLConnection? = null
  }

  private fun route(method: String, path: String): Allowed? {
    val allowed = routes[path] ?: if (method == "DELETE" && friendPath.matches(path)) Allowed("DELETE") else null
    return allowed?.takeIf { it.method == method }
  }

  private fun reply(status: Int, body: String?) = JSONObject()
    .put("status", status)
    .put("body", body ?: JSONObject.NULL)

  private fun rejected() = reply(400, null)

  /** Sends one restricted request. A cancelled coroutine disconnects its connection. */
  suspend fun request(value: Map<*, *>): JSONObject {
    val requestId = (value["requestId"] as? String)?.takeIf { id -> id.matches(sessionId) }
    val method = value["method"] as? String
    val path = value["path"] as? String
    if (requestId == null || method == null || path == null) return rejected()
    val allowed = route(method, path) ?: return rejected()
    val header = value["sessionId"]
    if (header != null && (header !is String || !header.matches(sessionId))) return rejected()
    val body = when (val raw = value["body"]) {
      null -> null
      is JSONObject, is JSONArray -> raw.toString()
      else -> JSONObject.wrap(raw)?.toString()
    }
    if (body != null && body.toByteArray().size > MAX_BODY) return rejected()
    val credential = if (allowed.anonymous) null else session.current ?: return reply(401, null)
    val job = currentCoroutineContext()[Job] ?: return rejected()
    val call = Call(job)
    if (calls.putIfAbsent(requestId, call) != null) return rejected()
    try {
      return withContext(Dispatchers.IO) {
        val connection = URL(origin + path).openConnection() as HttpURLConnection
        call.connection = connection
        try {
          job.ensureActive()
          configure(connection, method, path)
          if (credential != null) connection.setRequestProperty("Authorization", "Bearer " + session.read(credential))
          (header as? String)?.let { connection.setRequestProperty("X-Agent-Session", it) }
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

  /** One-time Google token exchange. Only the native adapter can call this route. */
  suspend fun exchange(nonce: String, token: String): JSONObject = withContext(Dispatchers.IO) {
    val connection = URL("$origin/v1/auth/google").openConnection() as HttpURLConnection
    try {
      configure(connection, "POST", "/v1/auth/google")
      write(connection, JSONObject().put("nonce", nonce).put("token", token).toString())
      val status = connection.responseCode
      reply(status, read(connection, status))
    } finally {
      connection.disconnect()
    }
  }

  private fun configure(connection: HttpURLConnection, method: String, path: String) {
    connection.instanceFollowRedirects = false
    connection.connectTimeout = CONNECT_TIMEOUT
    connection.readTimeout = if (path == POLL_PATH) POLL_READ_TIMEOUT else READ_TIMEOUT
    connection.requestMethod = method
    connection.useCaches = false
    connection.setRequestProperty("Accept", "application/json")
    if (path == POLL_PATH) {
      connection.setRequestProperty("Cache-Control", "no-store")
      connection.setRequestProperty("Pragma", "no-cache")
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
    private const val MAX_BODY = 32 * 1024
    private const val CONNECT_TIMEOUT = 10_000
    private const val READ_TIMEOUT = 12_000
    private const val POLL_READ_TIMEOUT = 45_000
    private const val POLL_PATH = "/v1/agent/next"
    private val friendPath = Regex("^/v1/friends/(?!(?:invite|preview|accept)$)[^/?#\\s]{1,300}$")
    private val sessionId = Regex("^[\\w-]{1,128}$")
    private val calls = ConcurrentHashMap<String, Call>()

    private val routes: Map<String, Allowed> = mapOf(
      "/v1/auth/challenge" to Allowed("POST", anonymous = true),
      "/v1/auth/sign-out" to Allowed("POST"),
      "/v1/account" to Allowed("DELETE"),
      "/v1/profile" to Allowed("PUT"),
      "/v1/streak" to Allowed("PUT"),
      "/v1/leaderboard" to Allowed("GET"),
      "/v1/friends/invite" to Allowed("POST"),
      "/v1/friends/preview" to Allowed("POST"),
      "/v1/friends/accept" to Allowed("POST"),
      "/v1/agent/connect" to Allowed("POST"),
      "/v1/agent/next" to Allowed("GET"),
      "/v1/agent/result" to Allowed("POST"),
      "/v1/agent/session" to Allowed("DELETE"),
    )

    /** Ends an in-flight request and closes its connection. Safe from any thread. */
    suspend fun cancel(requestId: String) {
      val call = calls.remove(requestId) ?: return
      call.job.cancel()
      withContext(Dispatchers.IO) { runCatching { call.connection?.disconnect() } }
    }
  }
}
