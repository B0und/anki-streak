import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtCore
import org.kde.layershell as Layer

ApplicationWindow {
    id: app
    title: "Anki Streak"
    width: 500
    height: 740
    minimumWidth: 440
    minimumHeight: 460
    visible: !widgetOnly
    header: TabBar {
        id: tabs
        TabButton { text: labels.progress }
        TabButton { text: labels.friends }
        TabButton { text: labels.agent }
        TabButton { text: labels.updates }
    }
    property var characters: catalog.characters
    readonly property string paletteId: characters[options.character]?.palette
        ?? (catalog.palettes[options.character] ? options.character : "miku")
    SystemPalette { id: systemColors }
    readonly property var colors: catalog.palettes[paletteId].app[
        systemColors.window.hslLightness < 0.5 ? "dark" : "light"]
    color: colors.background
    palette.window: colors.background
    palette.windowText: colors.text
    palette.text: colors.text
    palette.base: colors.surface
    palette.button: colors.surface
    palette.buttonText: colors.text
    palette.highlight: colors.accent
    palette.highlightedText: colors.onAccent
    property var study: ({kind: "loading"})
    property bool busy: false
    Settings {
        id: options
        property string character: "miku"
        property bool tall: false
        property string compactLayout: "current"
        property string tallLayout: "current"
        property int transparency: 0
        property bool pinned: false
        property string milestone: "firstReview"
        property int reviewTarget: Number(catalog.dailyGoals.reviewTarget)
        property int newTarget: Number(catalog.dailyGoals.newTarget)
        property int streakTarget: catalog.policy.streakTarget
        property string excludedIds: ""
        property bool notifications: false
        property bool automatic: true
    }
    readonly property var excluded: options.excludedIds ? options.excludedIds.split(",") : []
    function refresh(force) {
        busy = true
        backend.refresh({ excluded: app.excluded, milestone: options.milestone, reviewTarget: String(options.reviewTarget),
            newTarget: String(options.newTarget), streakTarget: String(options.streakTarget),
            notifications: options.notifications ? "on" : "off" }, force)
    }
    function activate(widget) {
        if (widget) options.pinned = true
        else {
            app.showNormal()
            app.raise()
            app.requestActivate()
        }
    }
    Component.onCompleted: {
        online.start()
        if (widgetOnly) options.pinned = true
        refresh(false)
    }
    onClosing: event => {
        if (options.pinned) {
            event.accepted = false
            hide()
        }
    }
    Connections {
        target: backend
        function onUpdated(result) {
            app.study = result
            app.busy = false
            services.send({action: "study", study: {kind: result.kind, streak: result.streak, clock: result.clock}})
        }
        function onRequested(widget) { app.activate(widget) }
    }
    Timer { interval: 60000; repeat: true; running: true; onTriggered: app.refresh(false) }
    Shortcut { sequence: StandardKey.Refresh; onActivated: app.refresh(true) }
    Shortcut { sequence: StandardKey.Quit; onActivated: Qt.quit() }
    Window {
        id: widget
        transientParent: null
        visible: options.pinned
        title: "Anki Streak"
        color: "transparent"
        width: face.implicitWidth + 40
        height: face.implicitHeight + 40
        flags: Qt.FramelessWindowHint | Qt.WindowDoesNotAcceptFocus
        Layer.Window.layer: Layer.Window.LayerBottom
        Layer.Window.anchors: Layer.Window.AnchorRight | Layer.Window.AnchorTop
        Layer.Window.exclusionZone: 0
        Layer.Window.keyboardInteractivity: Layer.Window.KeyboardInteractivityNone
        Layer.Window.scope: "anki-streak"
        StudyCard {
            id: face
            characters: app.characters
            anchors.centerIn: parent
            study: app.study
            prefs: options
            TapHandler { onTapped: app.activate(false) }
            HoverHandler { cursorShape: Qt.PointingHandCursor }
        }
    }
    Online {
        id: online
        anchors.fill: parent
        visible: tab !== 0
        tab: tabs.currentIndex
        prefs: options
        characters: app.characters
        foreground: app.visible && app.visibility !== Window.Minimized
        onPortraitsChanged: items => {
            const all = Object.assign({}, catalog.characters)
            for (const item of items) all[item.id] = item
            app.characters = all
        }
    }
    ScrollView {
        visible: tabs.currentIndex === 0
        anchors.fill: parent
        contentWidth: availableWidth
        ColumnLayout {
            width: Math.min(app.width, 540)
            x: (app.width - width) / 2
            spacing: 12
            ColumnLayout {
                Layout.fillWidth: true
                Layout.margins: 20
                spacing: 12
                RowLayout {
                    Label { text: labels.progress; font.pixelSize: 24; font.bold: true; Layout.fillWidth: true }
                    Button { text: app.busy ? labels.refreshing : labels.refresh; enabled: !app.busy; onClicked: app.refresh(true) }
                }
                StudyCard { characters: app.characters; Layout.alignment: Qt.AlignHCenter; study: app.study; prefs: options }
                Label {
                    visible: app.study.kind === "unavailable"
                    Layout.fillWidth: true
                    wrapMode: Text.Wrap
                    text: "AnkiConnect · 127.0.0.1:8765\n" + labels.offline
                }
                Label { visible: history.visible; text: labels.activity; font.bold: true }
                Grid {
                    id: history
                    visible: app.study.kind === "ready"
                    Layout.alignment: Qt.AlignHCenter
                    readonly property var counts: app.study.history?.counts.slice(6 - app.study.history.todayRow) ?? []
                    readonly property var thresholds: {
                        const sorted = counts.filter(n => n > 0).sort((a,b) => a - b)
                        return [0.45, 0.72, 0.9].map(p => sorted[Math.floor((sorted.length - 1) * p)] || 0)
                    }
                    rows: 7
                    flow: Grid.TopToBottom
                    spacing: 4
                    Repeater {
                        model: history.counts
                        Rectangle {
                            required property int modelData
                            required property int index
                            width: 17; height: 12; radius: 3
                            color: app.colors.heat[modelData ? 1 + history.thresholds.filter(n => modelData > n).length : 0]
                            border.width: index === history.counts.length - 1 ? 1 : 0
                            border.color: app.colors.accent
                            ToolTip.visible: hover.hovered
                            ToolTip.text: labels.widgetReviewCount.replace("{count}", modelData)
                            HoverHandler { id: hover }
                        }
                    }
                }
                RowLayout {
                    Label { text: labels.widget; font.pixelSize: 20; font.bold: true; Layout.fillWidth: true }
                    Switch { text: labels.pinned; checked: options.pinned; onToggled: options.pinned = checked }
                }
                GridLayout {
                    Layout.fillWidth: true
                    columns: 2
                    columnSpacing: 12
                    Label { text: labels.character }
                    ComboBox {
                        Layout.fillWidth: true
                        model: Object.keys(app.characters)
                        currentIndex: model.indexOf(options.character)
                        displayText: app.characters[options.character]?.name ?? ""
                        delegate: ItemDelegate { required property string modelData; width: parent.width; text: app.characters[modelData].name }
                        onActivated: { options.character = model[currentIndex]; online.config() }
                    }
                    Label { text: labels.layout }
                    ColumnLayout {
                        Layout.fillWidth: true
                        TabBar {
                            Layout.fillWidth: true
                            currentIndex: options.tall ? 1 : 0
                            TabButton { text: labels.compact; onClicked: options.tall = false }
                            TabButton { text: labels.tall; onClicked: options.tall = true }
                        }
                        ComboBox {
                            Layout.fillWidth: true
                            readonly property var layouts: options.tall ? catalog.layouts.tall : catalog.layouts.compact
                            model: layouts.map(key => labels[key])
                            currentIndex: layouts.indexOf(options.tall ? options.tallLayout : options.compactLayout)
                            onActivated: {
                                if (options.tall) options.tallLayout = layouts[currentIndex]
                                else options.compactLayout = layouts[currentIndex]
                            }
                        }
                    }
                    Label { text: labels.transparency }
                    Slider { Layout.fillWidth: true; to: 100; stepSize: 5; value: options.transparency; onMoved: { options.transparency = value; online.config() } }
                    Label { text: labels.milestone }
                    ComboBox {
                        Layout.fillWidth: true
                        readonly property var keys: ["firstReview", "finishDue", "reviewTarget", "newTarget", "streakTarget"]
                        model: keys.map(key => labels[key])
                        currentIndex: keys.indexOf(options.milestone)
                        onActivated: { options.milestone = keys[currentIndex]; app.refresh(false) }
                    }
                    Label { visible: target.visible; text: labels.targetInput }
                    SpinBox {
                        id: target
                        visible: options.milestone.endsWith("Target")
                        from: 1; to: catalog.policy.maxGoal; editable: true
                        value: visible ? options[options.milestone] : 1
                        onValueModified: { options[options.milestone] = value; app.refresh(false) }
                    }
                }
                CheckBox { text: labels.notifications; checked: options.notifications; onToggled: { options.notifications = checked; app.refresh(false) } }
                Button {
                    text: labels.reviewQueue
                    enabled: app.study.kind === "ready"
                    onClicked: deckPicker.open()
                }
                Dialog {
                    id: deckPicker
                    parent: Overlay.overlay
                    anchors.centerIn: parent
                    width: Math.min(app.width - 40, 500)
                    height: Math.min(440, app.height - 40)
                    title: labels.reviewQueue
                    modal: true
                    standardButtons: Dialog.Close
                    contentItem: ListView {
                        clip: true
                        model: Object.keys(app.study.decks ?? {})
                        delegate: CheckBox {
                            required property string modelData
                            width: ListView.view.width
                            text: app.study.decks[modelData]
                            checked: !app.excluded.includes(modelData)
                            onToggled: {
                                options.excludedIds = (checked ? app.excluded.filter(id => id !== modelData)
                                    : app.excluded.concat(modelData)).join(",")
                                app.refresh(false)
                            }
                        }
                    }
                }
            }
        }
    }
}
