package com.ankistreak.anime

import android.content.Context
import com.longbridge.nsh.NshView
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

// Updater policy runs the APK's bundled asset bundle in a restricted NSH view.
// It never runs the accepted OTA package: updates must keep working when a
// broken interface package is installed and the UI is closed.
internal fun evaluateUpdater(app: Context, request: JSONObject): JSONObject = runBlocking {
  withContext(Dispatchers.Main) {
    val answer = CompletableDeferred<Map<*, *>>()
    val view = NshView(app)
    try {
      check(view.setGrantedCapabilities("""{"host":["updater"]}"""))
      check(view.setParams(JSONObject().put("updater", request)))
      view.setErrorListener { answer.completeExceptionally(IllegalStateException("Updater engine failed")) }
      view.handle("updater") { data, reply ->
        runCatching { data as Map<*, *> }.fold(answer::complete, answer::completeExceptionally)
        reply.resolve(null)
      }
      // NSH defers engine startup until the first non-empty layout.
      view.layout(0, 0, 8, 8)
      view.loadAssetBundle("nsh")
      JSONObject(withTimeout(10_000) { answer.await() })
    } finally {
      view.destroy()
    }
  }
}
