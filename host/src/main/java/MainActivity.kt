package com.ankistreak.anime

import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import android.content.*
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.WindowInsets
import android.widget.TextView
import androidx.core.content.FileProvider
import com.longbridge.nsh.*
import kotlinx.coroutines.*
import org.json.JSONObject
import java.time.LocalDateTime

class MainActivity : ComponentActivity() {
  private lateinit var shell: NshView
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var connected = false
  private var activity = JSONObject()
  private var invite: String? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    activity = cached ?: JSONObject().put("kind","loading")
    invite = inviteFrom(intent)
    schedule(this)
    shell = NshView(this)
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        if (connected) shell.send("back", null) else finish()
      }
    })
    shell.setErrorListener { message ->
      android.util.Log.e("AnkiStreak",message)
      setContentView(TextView(this).apply {
        text = "Anki Streak could not start. Tap to reopen."
        gravity = android.view.Gravity.CENTER
        setOnClickListener { recreate() }
      })
    }
    shell.registerComponent("streak.portrait") { Portrait(it.context) }
    shell.registerComponent("streak.widget") { Preview(it.context) }
    shell.handle("connect") { _, reply ->
      connected = true
      reply.resolve(snapshot())
      invite = null
    }
    shell.handle("action") { data, reply ->
      runCatching { action(data as Map<*,*>) }
        .onSuccess { reply.resolve(null) }.onFailure { reply.reject("Action unavailable") }
    }
    shell.handle("friends") { data, reply ->
      scope.launch {
        runCatching { Friends(this@MainActivity).run(data as Map<*,*>) }
          .onSuccess { reply.resolve(it) }.onFailure {
            if (!Friends(this@MainActivity).signedIn && (data as? Map<*,*>)?.get("id") != "signin")
              reply.resolve(JSONObject().put("signedOut",true))
            else reply.reject("Request failed")
          }
      }
    }
    shell.handle("install") { data, reply ->
      scope.launch {
        runCatching {
          if (!packageManager.canRequestPackageInstalls()) {
            startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:$packageName")))
            return@runCatching "permission"
          }
          val apk = withContext(Dispatchers.IO) { Updates(applicationContext).download(data == "stable") }
          val uri = FileProvider.getUriForFile(this@MainActivity,"$packageName.apk-update",apk)
          startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
          "ready"
        }.onSuccess { reply.resolve(it) }.onFailure { if (it.message == "current") reply.resolve("current") else reply.reject("Install failed") }
      }
    }
    setContentView(shell)
    PackageLauncher.load(shell)
  }

  private fun inviteFrom(intent: Intent): String? = intent.data?.lastPathSegment?.takeIf { it.matches(Regex("[\\w-]{22}")) }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    invite = inviteFrom(intent)
    if (connected) {
      if (invite != null) shell.send("invite",invite) else shell.send("home",null)
      invite = null
    }
  }

  private fun snapshot(): JSONObject {
    val p = JSONObject()
    val keys = listOf("appearance","language","milestone","notifications","animate","reviewTarget","newTarget","streakTarget",
      "layout-compact","layout-tall","earned-achievements","onboarding")
    for (key in keys) p.put(key,settings.getString(key,null))
    p.put("theme",WidgetTheme.selected(this).id).put("transparency",widgetPrefs.getInt("backgroundTransparency",0).toString())
    p.put("excluded",org.json.JSONArray(widgetPrefs.getStringSet("dueReviewExcludedDecks",emptySet())!!.toList()))
    return JSONObject().put("prefs",p).put("activity",activity).put("invite",invite)
      .put("onboard",Rewards(this).shouldOnboard()).put("ru",ru())
      .put("dark",resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES)
      .put("signedIn",Friends(this).signedIn)
  }

  private fun refresh() {
    Study.refresh(this) { result ->
      runOnUiThread {
        if (isDestroyed) return@runOnUiThread
        activity = result
        if (connected) shell.send("snapshot",snapshot())
        val day = LocalDateTime.now().minusHours(4).toLocalDate().toString()
        if (connected && settings.getString("pendingCelebration",null) == day) {
          shell.send("celebrate",true)
          settings.edit().remove("pendingCelebration").apply()
        }
        if (result.optString("kind") == "ready" && !result.optBoolean("streakPending") && Friends(this).signedIn)
          scope.launch { runCatching { Friends(this@MainActivity).report(result) } }
      }
    }
  }

  private fun action(data: Map<*,*>) {
    val key = data["id"] as String
    val value = data["value"]
    when (key) {
      "permission" -> requestPermissions(arrayOf(ANKI_PERMISSION),1)
      "open" -> packageManager.getLaunchIntentForPackage("com.ichi2.anki")?.let { startActivity(it) }
      "refresh" -> refresh()
      "exit" -> moveTaskToBack(true)
      "pin" -> if (!manager.isRequestPinAppWidgetSupported || !manager.requestPinAppWidget(provider,null,null))
        android.widget.Toast.makeText(this,"Add Anki Streak from the widget picker",android.widget.Toast.LENGTH_LONG).show()
      "settings" -> startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:$packageName")))
      "share" -> startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,value as String),null))
      "decks" -> scope.launch {
        val decks = withContext(Dispatchers.IO) { runCatching { StudyReader(applicationContext).readDecks(applicationContext) }.getOrDefault(emptyList()) }
        shell.send("decks",decks)
      }
      "excluded" -> {
        widgetPrefs.edit().putStringSet("dueReviewExcludedDecks",(value as List<*>).filterIsInstance<String>().toSet()).apply()
        refresh()
      }
      "theme" -> {
        val theme = WidgetTheme.fromId(value as String)
        widgetPrefs.edit().putString("theme",theme.id).apply()
        reconcileLauncherIcon(this,theme)
        Study.redraw(this)
      }
      "transparency" -> {
        widgetPrefs.edit().putInt("backgroundTransparency",(value as Number).toInt().coerceIn(0,100)).apply()
        Study.redraw(this)
      }
      else -> {
        require(key in setOf("appearance","language","milestone","notifications","animate","reviewTarget","newTarget","streakTarget",
          "layout-compact","layout-tall","earned-achievements","onboarding"))
        settings.edit().putString(key,value as String).apply()
        if (key == "notifications" && value == "on" && android.os.Build.VERSION.SDK_INT >= 33)
          requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),2)
        if (key.startsWith("layout-") || key == "language" || key.endsWith("Target")) Study.redraw(this)
      }
    }
  }

  override fun onResume() { super.onResume(); refresh() }
  override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
    super.onRequestPermissionsResult(code,permissions,results)
    if (code == 1) refresh()
  }
  override fun onDestroy() { scope.cancel(); shell.destroy(); super.onDestroy() }
}
