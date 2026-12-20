package com.ankistreak.anime

import android.app.Activity
import androidx.credentials.*
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal val serviceOrigin = if (BuildConfig.BUILD_TYPE == "e2e") "http://127.0.0.1:8787" else "https://192.145.45.73"

/**
 * Native adapter for Friends and Agent mode. Credential prompts, token storage and the shared
 * HTTP transport stay here; workflow decisions live in [src/friendsClient.ts].
 */
class Friends(private val activity: Activity) {
  private val session = Session(activity.getSharedPreferences(if (BuildConfig.BUILD_TYPE == "e2e") "fixture-friends" else "nsh-friends", 0))
  private val transport = Transport(serviceOrigin, session)
  private var pending: Pair<String, String>? = null
  val signedIn get() = session.current != null

  suspend fun run(data: Map<*, *>): Any? = when (data["id"]) {
    "request" -> transport.request(requireNotNull(data["value"]) as Map<*, *>)
    "abort" -> {
      ((data["value"] as? Map<*, *>)?.get("requestId") as? String)?.let { Transport.cancel(it) }
      null
    }
    "credential" -> credential(requireNotNull(data["value"]) as Map<*, *>)
    "exchange" -> exchange(requireNotNull(data["value"]) as Map<*, *>)
    "forget" -> forget()
    "status" -> JSONObject().put("signedIn", signedIn)
    else -> error("Unknown operation")
  }

  private fun forget(): JSONObject {
    session.current?.let { session.clear(it) }
    return JSONObject().put("signedOut", true)
  }

  private fun remember(nonce: String, token: String): JSONObject {
    pending = nonce to token
    return JSONObject().put("ok", true)
  }

  suspend fun credential(value: Map<*, *>): JSONObject {
    val nonce = value["nonce"] as? String ?: return JSONObject().put("failure", "noGoogleAccount")
    val clientId = value["webClientId"] as? String ?: return JSONObject().put("failure", "noGoogleAccount")
    if (BuildConfig.BUILD_TYPE == "e2e") return remember(nonce, "fixture")
    val google = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
    return withContext(Dispatchers.Main) {
      try {
        val response = CredentialManager.create(activity).getCredential(activity,
          GetCredentialRequest.Builder().addCredentialOption(google).build())
        remember(nonce, GoogleIdTokenCredential.createFrom(response.credential.data).idToken)
      } catch (_: GetCredentialCancellationException) {
        JSONObject().put("cancelled", true)
      } catch (_: NoCredentialException) {
        JSONObject().put("failure", "noGoogleAccount")
      } catch (_: GetCredentialProviderConfigurationException) {
        JSONObject().put("failure", "noGoogleProvider")
      } catch (_: GetCredentialUnsupportedException) {
        JSONObject().put("failure", "noGoogleProvider")
      }
    }
  }

  /** Exchanges the Google ID token and stores the app session token natively. */
  suspend fun exchange(value: Map<*, *>): JSONObject {
    val nonce = value["nonce"] as? String ?: return JSONObject().put("failure", "friendsUnavailable")
    val token = pending?.takeIf { it.first == nonce }?.second ?: error("Expired sign-in")
    pending = null
    val reply = transport.exchange(nonce, token)
    val status = reply.optInt("status")
    if (status == 429) return JSONObject().put("failure", "rateLimited")
    if (status !in 200..299) return JSONObject().put("failure", "friendsUnavailable")
    val saved = runCatching { JSONObject(reply.optString("body")).getString("token") }.getOrNull()
      ?: return JSONObject().put("failure", "friendsUnavailable")
    withContext(Dispatchers.IO) { session.save(saved) }
    return JSONObject().put("ok", true)
  }

}
