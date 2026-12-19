package com.ankistreak.anime

import android.app.Activity
import androidx.credentials.*
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.*
import kotlinx.coroutines.*
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class Friends(private val activity: Activity) {
  private val session = Session(activity.getSharedPreferences(if (BuildConfig.BUILD_TYPE == "e2e") "fixture-friends" else "nsh-friends", 0))
  private val origin = if (BuildConfig.BUILD_TYPE == "e2e") "http://127.0.0.1:8787" else "https://192.145.45.73"
  val signedIn get() = session.current != null

  private suspend fun request(method: String, path: String, body: JSONObject? = null): JSONObject = withContext(Dispatchers.IO) {
    val connection = URL("$origin/v1/$path").openConnection() as HttpURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 10000
      connection.readTimeout = 12000
      connection.requestMethod = method
      val anonymous = path == "auth/challenge" || path == "auth/google"
      val credential = if (anonymous) null else requireNotNull(session.current)
      credential?.let { connection.setRequestProperty("Authorization", "Bearer " + session.read(it)) }
      if (body != null) {
        connection.doOutput = true
        connection.setRequestProperty("Content-Type","application/json")
        connection.outputStream.use { it.write(body.toString().toByteArray()) }
      }
      if (connection.responseCode == 401 && credential != null) session.clear(credential)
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
        val token = if (BuildConfig.BUILD_TYPE == "e2e") "fixture" else {
          val google = GetSignInWithGoogleOption.Builder(challenge.getString("webClientId")).setNonce(nonce).build()
          val result = try {
            CredentialManager.create(activity).getCredential(activity,
              GetCredentialRequest.Builder().addCredentialOption(google).build())
          } catch (_: GetCredentialCancellationException) {
            return JSONObject().put("cancelled", true)
          } catch (_: NoCredentialException) {
            return JSONObject().put("failure", "noGoogleAccount")
          } catch (_: GetCredentialProviderConfigurationException) {
            return JSONObject().put("failure", "noGoogleProvider")
          } catch (_: GetCredentialUnsupportedException) {
            return JSONObject().put("failure", "noGoogleProvider")
          }
          GoogleIdTokenCredential.createFrom(result.credential.data).idToken
        }
        val resultToken = runCatching { request("POST","auth/google",JSONObject().put("nonce",nonce).put("token",token)) }.onFailure { Reporting.failure("friends.exchange",it) }.getOrThrow()
        if(resultToken.has("failure")) return resultToken
        withContext(Dispatchers.IO) { session.save(resultToken.getString("token")) }
      }
      "signout","delete" -> {
        val previous = session.current
        if (data["id"] == "delete") {
          val result=request("DELETE","account")
          if(result.has("failure")) return result
        } else runCatching { request("POST","auth/sign-out") }
        previous?.let { session.clear(it) }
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
      Study.current().takeIf { it.has("clock") }?.let { runCatching { report(it) } }
    }
    val board = request("GET","leaderboard")
    if (board.has("failure")) board.put("signedIn", signedIn)
    return board
  }
}
