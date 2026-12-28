package com.ankistreak.anime

import androidx.activity.ComponentActivity
import android.content.*
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.TextView
import androidx.core.content.ContextCompat
import com.longbridge.nsh.*
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : ComponentActivity() {
  private lateinit var shell: NshView
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
  private var connected = false
  @Volatile private var foreground = false
  private var agentEpoch = 0
  @Volatile private var agentSession: String? = null

  private fun endAgent() {
    agentEpoch++
    val previous = agentSession
    agentSession = null
    if (previous != null) CustomCharacters.clear(applicationContext, previous)
  }
  private var restarting = false
  private var startingAcceptedPackage = false
  private val friends by lazy { Friends(this) }
  private val updates by lazy { Updates(applicationContext) }
  private val accessibilityReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (connected && this@MainActivity::shell.isInitialized && !isDestroyed) shell.send("snapshot", snapshot())
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    CustomCharacters.clear(applicationContext, null)
    schedule(this)
    val packageState = packageLaunchState(applicationContext)
    startingAcceptedPackage = packageState.accepted
    shell = NshView(this)
    val params = JSONObject()
    packageState.rejectedBuild?.let { params.put("rejectedBuild", it) }
    if (packageState.skipPackages) params.put("skipPackages", true)
    if (params.length() > 0) shell.setParams(params)
    shell.setErrorListener { message ->
      android.util.Log.e("AnkiStreak",message)
      Reporting.failure("shell.load")
      if (startingAcceptedPackage && quarantineCurrentPackage(applicationContext)) {
        startingAcceptedPackage = false
        shell.post { if (!isDestroyed) recreate() }
        return@setErrorListener
      }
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
      reply.resolve(snapshot().put("updateRestart", intent.getBooleanExtra("updateRestart", false)))
      intent.removeExtra("updateRestart")
    }
    shell.handle("action") { data, reply ->
      val request = data as Map<*, *>
      runCatching {
        when (request["id"]) {
          "agentBegin" -> {
            check(foreground)
            endAgent()
            agentEpoch
          }
          "agentGuard" -> {
            val epoch = (request["epoch"] as Number).toInt()
            val session = request["value"] as? String
            if (session == null) { if (epoch == agentEpoch) endAgent() }
            else {
              check(foreground && epoch == agentEpoch && agentSession == null && CustomCharacters.validSession(session))
              agentSession = session
            }
            null
          }
          "widgetSettings" -> saveWidgetSettings(request["value"] as Map<*, *>, request)
          else -> {
            action(request)
            if (request["id"] == "streakTarget" || request["id"] == "goals") shell.send("snapshot", snapshot())
            null
          }
        }
      }.onSuccess { reply.resolve(it) }.onFailure { failure ->
        Reporting.failure("android.action", failure)
        (request["id"] as? String)?.let { shell.send("actionError", it) }
        reply.reject("Action unavailable")
      }
    }
    shell.handle("characterAsset") { data, reply ->
      scope.launch {
        runCatching { characterAsset(data as Map<*, *>) }
          .onSuccess { reply.resolve(it) }
          .onFailure { reply.reject("Image request failed") }
      }
    }
    shell.handle("friends") { data, reply ->
      scope.launch {
        runCatching { friends.run(data as Map<*,*>) }
          .onSuccess { reply.resolve(it) }
          .onFailure {
            if (it !is CancellationException) Reporting.failure("friends.request", it)
            reply.reject("Request failed")
          }
      }
    }
    setContentView(shell)
    ContextCompat.registerReceiver(
      this,
      accessibilityReceiver,
      IntentFilter(ACCESSIBILITY_STATE_CHANGED),
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
    shell.handleUrlSchemeIntent(intent)
    PackageLauncher.load(shell)
  }

  // A fresh activity destroys the old NSH view, then lets NSH run and trial the staged
  // package from the next start. The clean intent must not replay an invite link.
  private fun restartShell() {
    if (restarting) return
    val fresh = Intent(this, MainActivity::class.java)
      .putExtra("updateRestart", true)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
    startActivity(fresh)
    restarting = true
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (intent.action == Intent.ACTION_VIEW && intent.data != null) shell.handleUrlSchemeIntent(intent)
    else if (connected) shell.send("home", null)
  }

  @Suppress("DEPRECATION")
  private fun snapshot(): JSONObject {
    val app = packageManager.getPackageInfo(packageName, 0)
    val rawPrefs = JSONObject()
    for (key in PREFERENCE_KEYS + listOf("reviewTarget", "newTarget", "layout")) {
      settings.safeString(key)?.let { rawPrefs.put(key, it) }
    }
    val activity = Study.current()
    val view = if (activity.optString("kind") == "ready") {
      JSONObject(activity.toString()).put("progress", StudyPolicy.progress(activity, rawPrefs))
    } else activity
    val widget = widgetPrefs.all
    val data = JSONObject()
      .put("customCharacters", CustomCharacters.list(this))
      .put("prefs", rawPrefs)
      .put("sizes", pinnedSizes())
      .put("activity", view)
      .put("firstInstall", app.firstInstallTime)
      .put("lastUpdate", app.lastUpdateTime)
      .put("signedIn", friends.signedIn)
      .put("dark", resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES)
      .put("notificationsAllowed", Rewards(this).canPostMilestone())
      .put("accessibilityEnabled", accessibilityServiceEnabled())
      .put("accessibilityConnected", AnkiAccessibilityService.isConnected)
      .put("automatic", updates.automatic)
      .put("lastCheck", settings.safeLong("lastCheck", 0))
      .put("excluded", JSONArray(excludedDecks().toList()))
    widget["theme"]?.let { data.put("theme", it) }
    widget["backgroundTransparency"]?.let { data.put("transparency", it) }
    settings.safeString("pendingCelebration")?.let { data.put("pendingCelebration", it) }
    return data
  }

  private fun refresh(manual: Boolean = false) {
    Study.refresh(this, manual, Study.Trigger.APP) { result, success ->
      runOnUiThread {
        if (isDestroyed) return@runOnUiThread
        if (connected) {
          shell.send("snapshot", snapshot())
          shell.send("studyRead", JSONObject().put("activity", result).put("success", success))
        }
      }
    }
  }

  private fun redrawWidgets(change: () -> Unit) {
    Study.redraw(this, change) { success -> if (!success) runOnUiThread {
      if (!isDestroyed) shell.send("actionError", "widget")
    } }
  }

  private suspend fun characterAsset(data: Map<*, *>): JSONObject? {
    val session = data["sessionId"] as String
    val command = data["command"] as Map<*, *>
    val deadline = (command["deadline"] as Number).toLong()
    val valid = { foreground && agentSession == session && System.currentTimeMillis() < deadline }
    check(valid())
    val app = applicationContext
    when (command["kind"]) {
      "stage" -> CustomCharacters.stage(app, session, command["asset"] as String, command["downloadToken"] as String, valid)
      "create" -> return CustomCharacters.create(app, session, command["name"] as String,
        command["palette"] as String, command["waiting"] as String, command["happy"] as? String, valid)
      "preview" -> {
        // Effect validates the preview command; Android still checks that the theme is available.
        val theme = command["theme"] as String
        require(WidgetTheme.fromId(app, theme).id == theme)
        val transparency = (command["transparency"] as Number).toInt()
        val png = app.renderAgentPreview(theme, transparency, command["happy"] as Boolean)
        CustomCharacters.transfer(session, command["uploadToken"] as String, valid, png)
      }
      else -> error("Unknown image operation")
    }
    return null
  }

  private fun saveWidgetSettings(patch: Map<*, *>, request: Map<*, *> = emptyMap<String, Any>()): JSONObject {
    val theme = (patch["theme"] as? String)?.let { id ->
      WidgetTheme.fromId(this, id).also { require(it.id == id) }
    }
    val transparency = (patch["transparency"] as? Number)?.toInt()
    redrawWidgets {
      if ("sessionId" in request) {
        check(foreground && agentSession != null && request["sessionId"] == agentSession)
        check(System.currentTimeMillis() < (request["deadline"] as Number).toLong())
      }
      val edit = widgetPrefs.edit()
      theme?.let { edit.putString("theme", it.id) }
      transparency?.let { edit.putInt("backgroundTransparency", it) }
      edit.apply()
    }
    theme?.let {
      runCatching { reconcileLauncherIcon(this, it) }.onFailure { shell.send("actionError", "theme") }
    }
    return JSONObject().put("theme", WidgetTheme.selected(this).id)
      .put("transparency", storedTransparency())
  }

  private fun action(data: Map<*,*>) {
    val key = data["id"] as String
    val value = data["value"]
    when (key) {
      "restart" -> restartShell()
      "studyTick" -> refresh()
      "autoDownload" -> updates.setAutomatic(data["automatic"] == true)
      "permission" -> requestPermissions(arrayOf(ANKI_PERMISSION),1)
      "open" -> startActivity(requireNotNull(packageManager.getLaunchIntentForPackage("com.ichi2.anki")))
      "refresh" -> refresh(true)
      "exit" -> moveTaskToBack(true)
      "pin" -> if (!manager.isRequestPinAppWidgetSupported || !manager.requestPinAppWidget(provider,null,null))
        android.widget.Toast.makeText(this,widgetLabels().getString("pinFallback"),android.widget.Toast.LENGTH_LONG).show()
      "notificationSettings" -> Rewards(this).openSettings()
      "accessibility" -> startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
      "share" -> startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,value as String),null))
      "decks" -> scope.launch {
        val decks = withContext(Dispatchers.IO) { runCatching { StudyReader(applicationContext).readDecks() }.getOrNull() }
        shell.send("decks",decks)
      }
      "goals" -> {
        val goals = value as Map<*, *>
        val reviews = goals["reviewTarget"] as String
        val newCards = goals["newTarget"] as String
        redrawWidgets {
          settings.edit().putString("reviewTarget", reviews)
            .putString("newTarget", newCards).apply()
        }
      }
      "excluded" -> {
        Study.setExcluded(this, (value as List<*>).map { it as String }.toSet())
        refresh()
      }
      "consumeCelebration" -> settings.edit().remove("pendingCelebration").apply()
      else -> {
        val preference = value as String
        val write = { settings.edit().putString(key, preference).apply() }
        if (data["redraw"] == true) redrawWidgets(write) else write()
        if (data["requestNotificationPermission"] == true && Build.VERSION.SDK_INT >= 33)
          requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),2)
      }
    }
  }

  override fun onResume() {
    super.onResume()
    foreground = true
    if (connected) shell.send("snapshot", snapshot())
    refresh()
  }
  override fun onPause() {
    foreground = false
    endAgent()
    super.onPause()
  }
  override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
    super.onRequestPermissionsResult(code,permissions,results)
    if (code == 1) refresh()
    if (code == 2 && connected) shell.send("snapshot", snapshot())
  }
  override fun onDestroy() {
    runCatching { unregisterReceiver(accessibilityReceiver) }
    endAgent()
    scope.cancel(); shell.destroy(); super.onDestroy()
  }
}
