package com.ankistreak.anime

import android.app.Activity
import androidx.credentials.*
import com.google.android.libraries.identity.googleid.*
import kotlinx.coroutines.*
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

class Friends(private val activity: Activity) {
  private val prefs = activity.getSharedPreferences("nsh-friends",0)
  val signedIn get() = prefs.contains("session")
  private suspend fun request(method: String, path: String, body: JSONObject? = null): JSONObject = withContext(Dispatchers.IO) {
    val connection = URL("https://192.145.45.73/v1/$path").openConnection() as HttpsURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 10000
      connection.readTimeout = 12000
      connection.requestMethod = method
      Session(prefs).read()?.let { connection.setRequestProperty("Authorization","Bearer $it") }
      if (body != null) {
        connection.doOutput = true
        connection.setRequestProperty("Content-Type","application/json")
        connection.outputStream.use { it.write(body.toString().toByteArray()) }
      }
      if (connection.responseCode == 401) prefs.edit().remove("session").apply()
      if (connection.responseCode == 429) return@withContext JSONObject().put("failure","rateLimited")
      if (connection.responseCode in listOf(404,409) && path.startsWith("friends/")) return@withContext JSONObject().put("failure","invalidCode")
      if (connection.responseCode == 409 && path=="account") return@withContext JSONObject().put("failure","deleteFailed")
      check(connection.responseCode in 200..299)
      val text = connection.inputStream.bufferedReader().use { it.readText() }
      if (text.isBlank()) JSONObject() else JSONObject(text)
    } finally { connection.disconnect() }
  }

  suspend fun report(data: JSONObject) {
    request("PUT","streak",JSONObject().put("streak",data.getInt("streak")).put("observedAt",data.getJSONObject("clock").getLong("at")))
  }

  suspend fun run(data: Map<*,*>): JSONObject {
    val value = data["value"] as? String ?: ""
    when (data["id"]) {
      "signin" -> {
        val challenge = runCatching { request("POST","auth/challenge") }.onFailure { Reporting.failure("friends.challenge",it) }.getOrThrow()
        if(challenge.has("failure")) return challenge
        val nonce = challenge.getString("nonce")
        val google = GetSignInWithGoogleOption.Builder(challenge.getString("webClientId")).setNonce(nonce).build()
        val result = runCatching { CredentialManager.create(activity).getCredential(activity, GetCredentialRequest.Builder().addCredentialOption(google).build()) }.onFailure { Reporting.failure("friends.credential",it) }.getOrThrow()
        val token = GoogleIdTokenCredential.createFrom(result.credential.data).idToken
        val session = runCatching { request("POST","auth/google",JSONObject().put("nonce",nonce).put("token",token)) }.onFailure { Reporting.failure("friends.exchange",it) }.getOrThrow()
        if(session.has("failure")) return session
        withContext(Dispatchers.IO) { Session(prefs).save(session.getString("token")) }
      }
      "signout","delete" -> {
        if (data["id"] == "delete") {
          val result=request("DELETE","account")
          if(result.has("failure")) return result
        } else runCatching { request("POST","auth/sign-out") }
        prefs.edit().remove("session").apply()
        return JSONObject().put("signedOut",true)
      }
      "profile" -> {
        val profile=request("PUT","profile",JSONObject().put("name",value.trim()).put("sharing",true))
        if(profile.has("failure")) return profile
      }
      "invite" -> return request("POST","friends/invite")
      "preview" -> return request("POST","friends/preview",JSONObject().put("code",value))
      "accept" -> return request("POST","friends/accept",JSONObject().put("code",value))
      "remove" -> return request("DELETE","friends/"+android.net.Uri.encode(value))
      "load" -> Unit
      else -> error("Unknown operation")
    }
    if (data["id"] in listOf("signin","profile")) {
      activity.cached?.takeIf { it.has("clock") && !it.optBoolean("streakPending") }?.let { runCatching { report(it) } }
    }
    return request("GET","leaderboard")
  }
}
