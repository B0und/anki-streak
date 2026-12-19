package com.ankistreak.anime

import android.content.Context
import com.longbridge.nsh.NshView
import com.longbridge.nsh.NshPackage
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

// Workers call from a background thread. Only the NSH view needs the main dispatcher.
internal fun <T> runPolicy(
  app: Context, parameter: String, result: String, input: JSONObject, timeout: Long,
  pkg: NshPackage?, decode: (Any?) -> T
): T = runBlocking {
  withContext(Dispatchers.Main) {
    val answer = CompletableDeferred<T>()
    val view = NshView(app)
    try {
      check(view.setGrantedCapabilities("""{"host":["$result"]}"""))
      check(view.setParams(JSONObject().put(parameter, input)))
      view.setErrorListener { answer.completeExceptionally(IllegalStateException("$parameter failed")) }
      view.handle(result) { data, reply ->
        runCatching { decode(data) }.fold(answer::complete, answer::completeExceptionally)
        reply.resolve(null)
      }
      // NSH defers engine startup until the first non-empty layout.
      view.layout(0, 0, 8, 8)
      if (pkg == null) check(view.loadAssetBundle("nsh")) else view.runPackage(pkg)
      withTimeout(timeout) { answer.await() }
    } finally { view.destroy() }
  }
}

// A faulty OTA must never control its own recovery.
internal fun evaluateUpdater(app: Context, request: JSONObject): JSONObject =
  runPolicy(app, "updater", "updater", request, 10_000, null) { JSONObject(it as Map<*, *>) }
