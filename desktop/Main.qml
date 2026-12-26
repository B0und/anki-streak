import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtCore
import org.kde.layershell as Layer

ApplicationWindow {
    id: app
    title: "Anki Streak"
    width: 730
    height: 558
    minimumWidth: 520
    minimumHeight: 460
    visible: !widgetOnly
    property string screen: "today"
    readonly property var pages: ({today: labels.today, widget: labels.widget, friends: labels.friends,
                                    agent: labels.agent, settings: labels.settings})
    property var characters: catalog.characters
    readonly property string paletteId: characters[options.character]?.palette
        ?? (catalog.palettes[options.character] ? options.character : "miku")
    readonly property var colors: catalog.palettes[paletteId].app.light
    color: "#fbfcfa"
    palette.window: color
    palette.windowText: colors.text
    palette.text: colors.text
    palette.base: "#ffffff"
    palette.button: "#eff4ef"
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
        property bool positionLocked: false
        property point position: Qt.point(1, 0)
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
    Shortcut { sequences: [StandardKey.Refresh]; onActivated: app.refresh(true) }
    Shortcut { sequences: [StandardKey.Quit]; onActivated: Qt.quit() }
    Window {
        id: widget
        transientParent: null
        visible: options.pinned
        title: "Anki Streak"
        color: "transparent"
        width: screen.width
        height: screen.height
        flags: Qt.FramelessWindowHint | Qt.WindowDoesNotAcceptFocus
        Layer.Window.layer: Layer.Window.LayerBottom
        Layer.Window.anchors: Layer.Window.AnchorRight | Layer.Window.AnchorTop
                            | Layer.Window.AnchorLeft | Layer.Window.AnchorBottom
        Layer.Window.exclusionZone: 0
        Layer.Window.keyboardInteractivity: Layer.Window.KeyboardInteractivityNone
        Layer.Window.scope: "anki-streak"
        // A fixed Wayland coordinate space keeps the cursor over the same point during a drag.
        // Hyprland ends a fast drag if the pointer outruns a moving input region.
        readonly property rect hitArea: move.active || (tap.pressed && !options.positionLocked)
            ? Qt.rect(0, 0, width, height) : Qt.rect(face.x, face.y, face.width, face.height)
        onHitAreaChanged: backend.widgetMask(widget, hitArea)
        StudyCard {
            id: face
            characters: app.characters
            study: app.study
            prefs: options
            readonly property int insetX: Math.min(20, Math.max(0, (widget.width - width) / 2))
            readonly property int insetY: Math.min(20, Math.max(0, (widget.height - height) / 2))
            readonly property int travelX: Math.max(0, widget.width - width - 2 * insetX)
            readonly property int travelY: Math.max(0, widget.height - height - 2 * insetY)
            function offset(fraction, travel, delta) {
                const value = Math.round(fraction * travel + delta)
                if (value <= 16) return 0
                if (value >= travel - 16) return travel
                return value
            }
            x: insetX + offset(options.position.x, travelX, move.active ? move.persistentTranslation.x : 0)
            y: insetY + offset(options.position.y, travelY, move.active ? move.persistentTranslation.y : 0)
            TapHandler { id: tap; onTapped: app.activate(false) }
            HoverHandler { cursorShape: options.positionLocked ? Qt.PointingHandCursor : Qt.OpenHandCursor }
            DragHandler {
                id: move
                enabled: !options.positionLocked
                target: null
                cursorShape: Qt.ClosedHandCursor
                onActiveChanged: {
                    if (active) return
                    const x = face.offset(options.position.x, face.travelX, persistentTranslation.x)
                    const y = face.offset(options.position.y, face.travelY, persistentTranslation.y)
                    options.position = Qt.point(face.travelX ? x / face.travelX : options.position.x,
                                                face.travelY ? y / face.travelY : options.position.y)
                    persistentTranslation = Qt.vector2d(0, 0)
                    options.sync()
                }
            }
        }
    }
    Rectangle {
        id: rail
        width: 66; height: parent.height
        color: "#eff4ef"
        Rectangle { anchors.right: parent.right; width: 1; height: parent.height; color: "#dce7e1" }
        ColumnLayout {
            anchors.fill: parent; anchors.margins: 12
            spacing: 10
            Rectangle {
                Layout.alignment: Qt.AlignHCenter
                Layout.topMargin: 6; Layout.bottomMargin: 12
                implicitWidth: 36; implicitHeight: 36; radius: 11; color: app.colors.accent
                Glyph { anchors.centerIn: parent; name: "layers"; ink: app.colors.onAccent; size: 22 }
            }
            Repeater {
                model: ["today", "widget", "friends", "agent", "settings"]
                ColumnLayout {
                    required property string modelData
                    Layout.fillHeight: modelData === "settings"
                    Layout.alignment: Qt.AlignHCenter
                    Item { visible: parent.modelData === "settings"; Layout.fillHeight: true }
                    ToolButton {
                        id: nav
                        readonly property string destination: parent.modelData
                        readonly property bool selected: app.screen === destination
                            || (destination === "settings" && app.screen === "queue")
                        implicitWidth: 42; implicitHeight: 42
                        Accessible.name: app.pages[destination]
                        ToolTip.visible: hovered || visualFocus
                        ToolTip.text: Accessible.name
                        ToolTip.delay: 300
                        background: Rectangle {
                            radius: 11
                            color: nav.selected ? app.colors.subtle : nav.hovered ? "#e1ece6" : "transparent"
                            border.color: app.colors.accent; border.width: nav.visualFocus ? 1 : 0
                        }
                        Glyph {
                            anchors.centerIn: parent
                            name: nav.destination
                            ink: nav.selected ? app.colors.accent : "#59766e"
                        }
                        onClicked: app.screen = destination
                    }
                }
            }
        }
    }
    Item {
        anchors.left: rail.right; anchors.right: parent.right
        height: parent.height
        ScrollView {
            anchors.fill: parent
            id: home
            contentHeight: dashboard.implicitHeight + 44
            visible: app.screen === "today"
            contentWidth: availableWidth
            clip: true
            Today {
                id: dashboard
                width: Math.min(home.availableWidth - 48, 830)
                x: (home.availableWidth - width) / 2
                y: 22
                study: app.study; prefs: options; colors: app.colors; busy: app.busy
                portrait: app.characters[options.character] ?? app.characters.miku
                onRefresh: app.refresh(true)
            }
        }
        ScrollView {
            id: appearance
            visible: app.screen === "widget"
            anchors.fill: parent
            contentWidth: availableWidth
            clip: true
            ColumnLayout {
                width: Math.min(appearance.availableWidth - 48, 600)
                x: (appearance.availableWidth - width) / 2
                spacing: 20
                RowLayout {
                    Layout.topMargin: 22
                    Label { text: labels.widget; font.pixelSize: 28; font.bold: true; Layout.fillWidth: true }
                    Toggle { text: labels.pinned; checked: options.pinned; onToggled: options.pinned = checked }
                }
                Rectangle {
                    Layout.fillWidth: true
                    implicitHeight: preview.implicitHeight + 36
                    color: app.colors.background; radius: 16
                    StudyCard {
                        id: preview
                        anchors.centerIn: parent
                        characters: app.characters; study: app.study; prefs: options
                    }
                }
                RowLayout {
                    Layout.fillWidth: true
                    Toggle {
                        text: labels.lockPosition
                        checked: options.positionLocked
                        onToggled: options.positionLocked = checked
                    }
                    Item { Layout.fillWidth: true }
                    ActionButton {
                        text: labels.resetPosition
                        enabled: !options.positionLocked
                        onClicked: options.position = Qt.point(1, 0)
                    }
                }
                GridLayout {
                    Layout.fillWidth: true
                    columns: 2
                    columnSpacing: 16; rowSpacing: 14
                    Label { text: labels.character }
                    Choice {
                        model: Object.keys(app.characters)
                        currentIndex: model.indexOf(options.character)
                        displayText: app.characters[options.character]?.name ?? ""
                        delegate: ItemDelegate { required property string modelData; width: parent.width; text: app.characters[modelData].name }
                        onActivated: { options.character = model[currentIndex]; online.config() }
                    }
                    Label { text: labels.layout }
                    ColumnLayout {
                        Layout.fillWidth: true
                        RowLayout {
                            ActionButton { Layout.fillWidth: true; highlighted: !options.tall; text: labels.compact; onClicked: options.tall = false }
                            ActionButton { Layout.fillWidth: true; highlighted: options.tall; text: labels.tall; onClicked: options.tall = true }
                        }
                        Choice {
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
                }
                Item { implicitHeight: 4 }
            }
        }
        Component {
            id: preferencesPage
            ColumnLayout {
                spacing: 14
                GridLayout {
                    Layout.fillWidth: true
                    columns: 2; columnSpacing: 16
                    Label { text: labels.milestone }
                    Choice {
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
                Toggle { text: labels.notifications; checked: options.notifications; onToggled: { options.notifications = checked; app.refresh(false) } }
                ActionButton { text: labels.reviewQueue; enabled: app.study.kind === "ready"; onClicked: app.screen = "queue" }
                Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#dce7e1" }
            }
        }
        ColumnLayout {
            visible: app.screen === "queue"
            anchors.fill: parent; anchors.margins: 24
            RowLayout {
                ToolButton {
                    implicitWidth: 34; implicitHeight: 34
                    Glyph { anchors.centerIn: parent; name: "back"; ink: app.colors.accent }
                    Accessible.name: labels.settings
                    onClicked: app.screen = "settings"
                }
                Label { text: labels.reviewQueue; font.pixelSize: 24; font.bold: true }
            }
            ListView {
                Layout.fillWidth: true; Layout.fillHeight: true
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
        Online {
            id: online
            anchors.fill: parent
            visible: ["friends", "agent", "settings"].includes(screen)
            preferences: preferencesPage
            screen: app.screen
            heading: app.pages[app.screen] ?? ""
            prefs: options
            characters: app.characters
            foreground: app.visible && app.visibility !== Window.Minimized
            onPortraitsChanged: items => {
                const all = Object.assign({}, catalog.characters)
                for (const item of items) all[item.id] = item
                app.characters = all
            }
        }
    }
}
