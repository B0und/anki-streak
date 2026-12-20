package com.ankistreak.anime

import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import android.content.*
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.WindowInsets
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.longbridge.nsh.*
import kotlinx.coroutines.*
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
    if (previous != null) scope.launch(Dispatchers.IO) { CustomCharacters.clear(applicationContext, previous) }
  }
  private var invite: String? = null
  private var awaitingInstallPermission = false
  private var restarting = false
  private val friends by lazy { Friends(this) }
  private val updates by lazy { Updates(applicationContext) }
  private val accessibilityReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (connected && this@MainActivity::shell.isInitialized && !isDestroyed) shell.send("snapshot", snapshot())
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    invite = inviteFrom(intent)
    scope.launch(Dispatchers.IO) { CustomCharacters.clear(applicationContext, null) }
    schedule(this)
    updates.schedule()
    scope.launch(Dispatchers.IO) {
      runCatching { updates.cleanCache() }.onFailure { Reporting.failure("updates.cleanup", it) }
    }
    shell = NshView(this)
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        if (connected) shell.send("back", null) else finish()
      }
    })
    shell.setErrorListener { message ->
      android.util.Log.e("AnkiStreak",message)
      Reporting.failure("shell.load")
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
      deliverCelebration()
      invite = null
    }
    shell.handle("action") { data, reply ->
      runCatching {
        val request = data as Map<*, *>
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
              check(foreground && epoch == agentEpoch && agentSession == null && session.isNotBlank())
              agentSession = session
            }
            null
          }
          "widgetSettings" -> saveWidgetSettings(request["value"] as Map<*, *>, request)
          else -> { action(request); null }
        }
      }.onSuccess { reply.resolve(it) }.onFailure {
          val key=(data as? Map<*,*>)?.get("id")
          Reporting.failure("android.action",it)
          val reason=when(key) {
            "share" -> "inviteShareFailed"; "theme" -> "themeError"; "transparency" -> "transparencyError"
            "permission" -> "permissionError"; "open" -> "openError"; "pin" -> "pinFallback"
            "accessibility" -> "accessibilityError"; "restart" -> "restartError"
            else -> "settingsError"
          }
          shell.send("actionError",reason)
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
    shell.handle("canPrefetch") { _, reply -> reply.resolve(updates.allowDownload()) }
    shell.handle("check") { data, reply ->
      scope.launch {
        runCatching { withContext(Dispatchers.IO) { updates.checkRelease(data=="stable") } }
          .onSuccess { reply.resolve(it) }
          .onFailure { if(it.message=="current") reply.resolve(null) else { Reporting.failure("updates.check",it); reply.reject("Check failed") } }
      }
    }
    shell.handle("install") { data, reply ->
      scope.launch {
        runCatching {
          val request = data as Map<*, *>
          val apk = withContext(Dispatchers.IO) {
            updates.download(request["channel"] == "stable", request["version"] as String, request["prepare"] == true) { sample ->
              runOnUiThread { if (!isDestroyed) shell.send("progress", sample) }
            }
          }
          if (request["prepare"] == true) return@runCatching "prepared"
          if (!packageManager.canRequestPackageInstalls()) {
            startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
            awaitingInstallPermission = true
            return@runCatching "permission"
          }
          val uri = FileProvider.getUriForFile(this@MainActivity,"$packageName.apk-update",apk)
          startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
          "ready"
        }.onSuccess { reply.resolve(it) }.onFailure { if (it.message == "current") reply.resolve("current") else { Reporting.failure("updates.install",it); reply.reject("Install failed") } }
      }
    }
    setContentView(shell)
    ContextCompat.registerReceiver(
      this,
      accessibilityReceiver,
      IntentFilter(ACCESSIBILITY_STATE_CHANGED),
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
    PackageLauncher.load(shell)
  }

  private fun inviteFrom(intent: Intent): String? = intent.data?.lastPathSegment?.takeIf { it.matches(Regex("[\\w-]{22}")) }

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
    invite = inviteFrom(intent)
    if (connected) {
      if (invite != null) shell.send("invite",invite) else shell.send("home",null)
      invite = null
    }
  }

  @Suppress("DEPRECATION")
  private fun snapshot(): JSONObject {
    val app = packageManager.getPackageInfo(packageName, 0)
    val p = JSONObject()
    val keys = listOf("appearance","language","milestone","notifications","animate","reviewTarget","newTarget","streakTarget",
      "layout-compact","layout-tall","earned-achievements","onboarding")
    for (key in keys) p.put(key,settings.getString(key,null))
    for (size in listOf("compact","tall")) p.put("layout-$size",layoutFor(size))
    p.put("theme",WidgetTheme.selected(this).id).put("transparency",widgetPrefs.getInt("backgroundTransparency",0).toString())
    p.put("autoDownload", if (updates.automatic) "on" else "off")
    p.put("excluded",org.json.JSONArray(widgetPrefs.getStringSet(DUE_REVIEW_EXCLUDED_DECKS,emptySet())!!.toList()))
    return JSONObject().put("customCharacters", CustomCharacters.list(this)).put("prefs",p).put("sizes",pinnedSizes()).put("activity",Study.current()).put("invite",invite)
      .put("firstInstall", app.firstInstallTime).put("lastUpdate", app.lastUpdateTime)
      .put("ru",resources.configuration.locales[0].language == "ru")
      .put("dark",resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES)
      .put("notificationsAllowed",Rewards(this).canPostMilestone())
      .put("accessibilityEnabled",accessibilityServiceEnabled())
      .put("accessibilityConnected",AnkiAccessibilityService.isConnected)
      .put("apiLevel",Build.VERSION.SDK_INT)
      .put("lastCheck",settings.getLong("lastCheck",0).takeIf { it>0 }?.let { android.text.format.DateFormat.getTimeFormat(this).format(java.util.Date(it)) })
      .put("signedIn",friends.signedIn)
  }

  private fun deliverCelebration() {
    if (!connected || !lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)) return
    if (settings.getString("animate", null) != "off" &&
      settings.getString("pendingCelebration", null) == celebrationDay()) {
      shell.send("celebrate", true)
      settings.edit().remove("pendingCelebration").apply()
    }
  }

  private fun refresh(manual: Boolean = false) {
    Study.refresh(this, manual) { result,success ->
      runOnUiThread {
        if (isDestroyed) return@runOnUiThread
        if (connected && manual) shell.send("sync",if (success && result.optString("kind")=="ready") "refreshSuccess" else "refreshError")
        if (connected) shell.send("snapshot",snapshot())
        deliverCelebration()
        if (connected) shell.send("studyRead", result)
      }
    }
  }

  private fun redrawWidgets(change: () -> Unit) {
    Study.redraw(this,change) { success -> if (!success) runOnUiThread {
      if (!isDestroyed) shell.send("actionError","widgetAppearanceFailed")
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
        val theme = command["theme"] as String
        require(WidgetTheme.fromId(app, theme).id == theme)
        val transparency = (command["transparency"] as Number).toInt()
        require(transparency in 0..100)
        val png = app.renderAgentPreview(theme, transparency, command["happy"] as Boolean)
        CustomCharacters.sendPreview(session, command["uploadToken"] as String, png, valid)
      }
      else -> error("Unknown image operation")
    }
    return null
  }

  private fun saveWidgetSettings(patch: Map<*, *>, request: Map<*, *> = emptyMap<String, Any>()): JSONObject {
    require(patch.isNotEmpty() && patch.keys.all { it == "theme" || it == "transparency" })
    val theme = if ("theme" in patch) WidgetTheme.fromId(this, patch["theme"] as String).also { require(it.id == patch["theme"]) } else null
    val transparency = if ("transparency" in patch) {
      val value = (patch["transparency"] as Number).toDouble()
      require(value in 0.0..100.0 && value == value.toInt().toDouble())
      value.toInt()
    } else null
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
      runCatching { reconcileLauncherIcon(this, it) }.onFailure { shell.send("actionError", "themeError") }
    }
    return JSONObject().put("theme", WidgetTheme.selected(this).id)
      .put("transparency", widgetPrefs.getInt("backgroundTransparency", 0))
  }

  private fun action(data: Map<*,*>) {
    val key = data["id"] as String
    val value = data["value"]
    when (key) {
      "restart" -> restartShell()
      "studyTick" -> refresh()
      "autoDownload" -> updates.setAutomatic(value == "on")
      "permission" -> requestPermissions(arrayOf(ANKI_PERMISSION),1)
      "open" -> startActivity(requireNotNull(packageManager.getLaunchIntentForPackage("com.ichi2.anki")))
      "refresh" -> refresh(true)
      "exit" -> moveTaskToBack(true)
      "pin" -> if (!manager.isRequestPinAppWidgetSupported || !manager.requestPinAppWidget(provider,null,null))
        android.widget.Toast.makeText(this,widgetLabels().getString("pinFallback"),android.widget.Toast.LENGTH_LONG).show()
      "notificationSettings" -> Rewards(this).openSettings()
      "accessibility" -> startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
      "copy" -> getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Anki Streak",value as String))
      "settings" -> startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:$packageName")))
      "share" -> startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,value as String),null))
      "decks" -> scope.launch {
        val decks = withContext(Dispatchers.IO) { runCatching { StudyReader(applicationContext).readDecks() }.getOrNull()?.sortedBy { it["name"] } }
        shell.send("decks",decks)
      }
      "goals" -> {
        val goals = value as Map<*, *>
        val reviews = (goals["reviewTarget"] as String).toInt()
        val newCards = (goals["newTarget"] as String).toInt()
        require(reviews in 1..9999 && newCards in 1..9999)
        redrawWidgets {
          settings.edit().putString("reviewTarget", reviews.toString())
            .putString("newTarget", newCards.toString()).apply()
        }
      }
      "excluded" -> {
        Study.setExcluded(this, (value as List<*>).filterIsInstance<String>().toSet())
        refresh()
      }
      "theme", "transparency" -> saveWidgetSettings(mapOf(key to value))
      else -> {
        require(key in setOf("appearance","language","milestone","notifications","animate","reviewTarget","newTarget","streakTarget",
          "layout-compact","layout-tall","earned-achievements","onboarding"))
        if (key.startsWith("layout-") || key == "language" || key.endsWith("Target")) {
          redrawWidgets { settings.edit().putString(key,value as String).apply() }
        } else settings.edit().putString(key,value as String).apply()
        if (key == "notifications" && value == "on" && android.os.Build.VERSION.SDK_INT >= 33)
          requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),2)
      }
    }
  }

  override fun onResume() {
    super.onResume()
    foreground = true
    if (awaitingInstallPermission) {
      awaitingInstallPermission = false
      if (connected) shell.send("installAllowed", packageManager.canRequestPackageInstalls())
    }
    if (connected) {
      shell.send("active", true)
      shell.send("snapshot", snapshot())
    }
    refresh()
  }
  override fun onPostResume() {
    super.onPostResume()
    deliverCelebration()
  }
  override fun onPause() {
    foreground = false
    endAgent()
    if (connected) shell.send("active", false)
    super.onPause()
  }
  override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
    super.onRequestPermissionsResult(code,permissions,results)
    if (code == 1) refresh()
    if (code == 2 && connected) shell.send("snapshot",snapshot())
  }
  override fun onDestroy() {
    runCatching { unregisterReceiver(accessibilityReceiver) }
    endAgent()
    scope.cancel(); shell.destroy(); super.onDestroy()
  }
}
