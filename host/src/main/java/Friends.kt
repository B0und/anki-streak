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
        val challenge = request("POST","auth/challenge")
        val nonce = challenge.getString("nonce")
        val google = GetSignInWithGoogleOption.Builder(challenge.getString("webClientId")).setNonce(nonce).build()
        val result = CredentialManager.create(activity).getCredential(activity, GetCredentialRequest.Builder().addCredentialOption(google).build())
        val token = GoogleIdTokenCredential.createFrom(result.credential.data).idToken
        val session = request("POST","auth/google",JSONObject().put("nonce",nonce).put("token",token))
        withContext(Dispatchers.IO) { Session(prefs).save(session.getString("token")) }
      }
      "signout","delete" -> {
        if (data["id"] == "delete") request("DELETE","account") else runCatching { request("POST","auth/sign-out") }
        prefs.edit().remove("session").apply()
        return JSONObject().put("signedOut",true)
      }
      "profile" -> return request("PUT","profile",JSONObject().put("name",value.trim()).put("sharing",true))
      "invite" -> return request("POST","friends/invite")
      "preview" -> return request("POST","friends/preview",JSONObject().put("code",value))
      "accept" -> return request("POST","friends/accept",JSONObject().put("code",value))
      "remove" -> return request("DELETE","friends/"+android.net.Uri.encode(value))
      "load" -> Unit
      else -> error("Unknown operation")
    }
    return request("GET","leaderboard")
  }
}
