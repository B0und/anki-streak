package com.ankistreak.anime

import android.os.Build
import io.sentry.SentryClient
import io.sentry.SentryEvent
import io.sentry.SentryLevel
import io.sentry.SentryOptions
import io.sentry.protocol.Message
import java.util.concurrent.Executors
import kotlinx.coroutines.CancellationException

// Only explicit failures are sent. Never attach credentials, raw exception messages or request data.
internal object Reporting {
  private val worker = Executors.newSingleThreadExecutor()
  private val client by lazy {
    SentryClient(SentryOptions().apply {
      dsn = BuildConfig.SENTRY_DSN
      integrations.clear()
      eventProcessors.clear()
      isSendDefaultPii = false
      isAttachThreads = false
      isAttachStacktrace = false
      isAttachServerName = false
    })
  }
  fun failure(operation: String, cause: Throwable? = null) {
    if (BuildConfig.DEBUG || cause is CancellationException || cause is androidx.credentials.exceptions.GetCredentialCancellationException) return
    val code = when(cause) {
      is java.net.SocketTimeoutException -> "timeout"
      is java.io.IOException -> "network"
      is org.json.JSONException -> "invalid-response"
      else -> "unexpected"
    }
    worker.execute {
      runCatching {
        client.captureEvent(SentryEvent().apply {
          message = Message().apply { formatted = "Android failure: $operation" }
          release = "${BuildConfig.APPLICATION_ID}@${BuildConfig.VERSION_NAME}+${BuildConfig.VERSION_CODE}"
          dist = BuildConfig.VERSION_CODE.toString()
          environment = "production"
          platform = "java"
          level = SentryLevel.ERROR
          setTag("operation",operation)
          setTag("code",code)
          setTag("android.api",Build.VERSION.SDK_INT.toString())
          setTag("device.model",Build.MODEL)
          fingerprints = listOf("android",operation,code)
        },null,null)
      }
    }
  }
}
