import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ScrollView {
    id: page
    required property string screen
    required property string heading
    required property Component preferences
    clip: true
    required property var study
    readonly property string activeProfile: study.kind === "ready" ? study.profile ?? "" : ""
    readonly property bool sharing: !!activeProfile && activeProfile === prefs.friendsProfile
    required property var prefs
    required property bool foreground
    required property var characters
    signal portraitsChanged(var items)
    property bool failed: false
    property bool signedIn: false
    property bool busy: false
    property var board: null
    property var agent: ({status: "off"})
    property var update: ({})
    property string failure: ""
    property string invite: ""
    property string confirmation: ""
    property string argument: ""
    property string subject: ""
    readonly property bool connected: !["off", "disconnected"].includes(agent.status)
    contentWidth: availableWidth
    function send(action, value = "") { services.send({ action, value }) }
    function updateStudy() {
        // Clear the cached report too, since profile edits can include a streak.
        services.send({ action: "study", study: sharing
            ? {kind: study.kind, streak: study.streak, clock: study.clock} : {kind: "loading"} })
    }
    function shareCurrent() {
        prefs.friendsProfile = activeProfile
        prefs.sync()
        updateStudy()
    }
    function friends(action, value = "") {
        if (busy) return
        busy = true
        failure = ""
        send(action, value)
    }
    function confirm(action, value, name) {
        confirmation = action
        argument = value
        subject = name
        prompt.open()
    }
    function config() {
        services.send({action: "appearance", theme: prefs.character, transparency: prefs.transparency})
    }
    function schedule() { send("auto", prefs.automatic && foreground ? "on" : "off") }
    function start() {
        services.start()
        send("init")
        config()
        schedule()
    }
    function result(value) {
        busy = false
        failure = value.failure ?? ""
        if (value.signedOut) {
            prefs.friendsProfile = ""
            prefs.sync()
            updateStudy()
            signedIn = false
            board = null
            invite = ""
            code.clear()
            name.clear()
            prompt.close()
        } else if (value.friends) {
            signedIn = true
            board = value
            name.text = value.me?.name ?? ""
        } else if (value.signedIn) signedIn = true
        else if (value.link) invite = value.link
        else if (value.invite) confirm("accept", value.invite, value.name)
    }
    onScreenChanged: {
        contentItem.contentY = 0
        if (screen === "friends" && signedIn && !busy) friends("load")
    }
    onForegroundChanged: {
        if (!foreground && connected) send("disconnect")
        schedule()
    }
    Connections {
        target: services
        function onUnavailable() { page.failed = true; page.busy = false }
        function onReceived(event, value) {
            switch (event) {
            case "account":
                page.signedIn = value
                if (value && page.screen === "friends") page.friends("load")
                break
            case "friends": page.result(value); break
            case "agent": page.agent = value; break
            case "characters": page.portraitsChanged(value); break
            case "update": page.update = value; break
            case "apply": {
                const ok = page.foreground && page.agent.status === "ready" && Date.now() < value.deadline
                    && (!value.patch.theme || page.characters[value.patch.theme] !== undefined)
                if (ok) {
                    page.prefs.character = value.patch.theme ?? page.prefs.character
                    page.prefs.transparency = value.patch.transparency ?? page.prefs.transparency
                    page.prefs.sync()
                    page.config()
                }
                services.send({action:"reply", id:value.id, value:ok ? "ok" : ""})
                break
            }
            case "portrait": {
                const limits = catalog.agentPolicy
                const data = page.foreground && page.agent.status === "ready"
                    ? services.portrait(value.data, limits.minEdge, limits.maxEdge, limits.storedEdge) : ""
                services.send({action:"reply", id:value.id, value:data})
                break
            }
            case "preview": page.preview(value); break
            }
        }
    }

    function preview(value) {
        const finish = data => services.send({action:"reply", id:value.id, value:data})
        if (!foreground || agent.status !== "ready" || !characters[value.theme]) {
            finish("")
            return
        }
        sample.prefs = { character:value.theme, transparency:value.transparency, tall:false, compactLayout:"current" }
        sample.happy = value.happy
        if (!sample.grabToImage(result => finish(services.png(result)), Qt.size(sample.width, sample.height)))
            finish("")
    }
    StudyCard {
        id: sample
        parent: Overlay.overlay
        x: -width - 100
        width: catalog.previewSample.width
        height: catalog.previewSample.height
        characters: page.characters
        prefs: ({character:"miku", transparency:0, tall:false, compactLayout:"current"})
        study: catalog.previewSample.activity
    }

    ColumnLayout {
        width: Math.min(page.availableWidth, 648)
        x: (page.availableWidth - width) / 2
        ColumnLayout {
            Layout.fillWidth: true
            Layout.margins: 24
            spacing: 14
            Label {
                font.pixelSize: 28; font.bold: true
                text: page.heading
            }
            Loader {
                Layout.fillWidth: true
                active: page.screen === "settings"; visible: active
                sourceComponent: page.preferences
            }
            Label {
                Layout.fillWidth: true; wrapMode: Text.Wrap
                visible: page.failed || (page.screen !== "settings" && (page.busy || page.failure !== ""))
                text: page.failed ? labels.serviceError : page.busy ? labels.working : labels[page.failure] ?? labels.friendsUnavailable
            }
            Rectangle {
                visible: !page.signedIn && page.screen !== "settings" && !page.failed
                Layout.fillWidth: true
                implicitHeight: welcome.implicitHeight + 64
                radius: 18; color: page.palette.button
                ColumnLayout {
                    id: welcome
                    anchors.centerIn: parent
                    width: Math.min(360, parent.width - 44); spacing: 18
                    Glyph {
                        Layout.alignment: Qt.AlignHCenter
                        name: page.screen === "agent" ? "agent" : "friends"
                        size: 36; ink: page.palette.highlight
                    }
                    Label {
                        Layout.fillWidth: true; wrapMode: Text.Wrap
                        horizontalAlignment: Text.AlignHCenter
                        text: page.screen === "agent" ? labels.agentHelp : labels.sharing
                    }
                    ActionButton {
                        Layout.alignment: Qt.AlignHCenter
                        text: labels.signIn; enabled: !page.busy; highlighted: true
                        onClicked: { page.shareCurrent(); page.friends("signin") }
                    }
                }
            }
            ColumnLayout {
                Layout.fillWidth: true
                visible: page.screen === "friends" && page.signedIn
                enabled: !page.busy
                spacing: 12
                RowLayout {
                    Label { text: labels.leaderboard; font.bold: true; Layout.fillWidth: true }
                    ActionButton { text: labels.refresh; onClicked: page.friends("load") }
                }
                RowLayout {
                    visible: !!page.activeProfile && !page.sharing
                    Label { text: labels.sharingPaused; wrapMode: Text.Wrap; Layout.fillWidth: true }
                    ActionButton { text: labels.shareProfile; onClicked: page.shareCurrent() }
                }
                Repeater {
                    model: page.board?.scores ?? []
                    ColumnLayout {
                        id: entry
                        required property var modelData
                        readonly property var friend: modelData.friend
                        Layout.fillWidth: true
                        Label { visible: !!entry.modelData.heading; text: labels[entry.modelData.heading] ?? ""; font.bold: true }
                        RowLayout {
                            Layout.fillWidth: true
                            Label {
                                Layout.fillWidth: true; elide: Text.ElideRight; textFormat: Text.PlainText
                                font.bold: entry.friend.id === "me"
                                text: (entry.modelData.rank ? entry.modelData.rank + ". " : "") + entry.friend.name
                            }
                            Label { text: entry.friend.report ? labels.widgetStreak.replace("{count}", entry.friend.report.streak) : "–" }
                            ActionButton {
                                visible: entry.friend.id !== "me"
                                text: labels.remove
                                onClicked: page.confirm("remove", entry.friend.id, entry.friend.name)
                            }
                        }
                    }
                }
                Label { visible: page.board?.friends.length === 0; text: labels.noFriends }
                Label { text: labels.profile; font.bold: true }
                Label { text: labels.sharing; wrapMode: Text.Wrap; Layout.fillWidth: true }
                RowLayout {
                    TextField { id: name; Layout.fillWidth: true; placeholderText: labels.displayName; maximumLength: 40 }
                    ActionButton {
                        text: page.board?.me ? labels.saveName : labels.createProfile
                        enabled: !!name.text.trim() && !!page.board
                        onClicked: page.friends("profile", name.text)
                    }
                }
                ColumnLayout {
                    Layout.fillWidth: true; visible: !!page.board?.me
                    ActionButton { text: labels.invite; onClicked: page.friends("invite") }
                    RowLayout {
                        visible: !!page.invite
                        TextField { readOnly: true; text: page.invite; Layout.fillWidth: true; selectByMouse: true }
                        ActionButton { text: labels.copyLink; onClicked: services.copy(page.invite) }
                    }
                    RowLayout {
                        TextField { id: code; placeholderText: labels.inviteCode; Layout.fillWidth: true }
                        ActionButton { text: labels.checkCode; enabled: !!code.text.trim(); onClicked: page.friends("preview", code.text) }
                    }
                }
                RowLayout {
                    ActionButton { text: labels.signOut; onClicked: page.friends("signout") }
                    ActionButton { text: labels.deleteAccount; onClicked: page.confirm("delete", "", "") }
                }
                ActionButton { visible: page.failure === "signoutFailed"; text: labels.forget; onClicked: page.friends("forget") }
            }
            ColumnLayout {
                Layout.fillWidth: true; spacing: 12; visible: page.screen === "agent" && page.signedIn
                Label { text: labels[page.agent.status]; font.bold: true }
                Label { text: labels.agentHelp; Layout.fillWidth: true; wrapMode: Text.Wrap }
                Label {
                    visible: !!page.agent.client; textFormat: Text.PlainText
                    text: page.agent.client ?? ""; Layout.fillWidth: true; wrapMode: Text.WrapAnywhere
                }
                Label {
                    visible: !!page.agent.code || !!page.agent.reason
                    text: labels[page.agent.reason === "expired" ? "pairExpired" : page.agent.reason] ?? labels.pairHelp
                    Layout.fillWidth: true; wrapMode: Text.Wrap
                }
                RowLayout {
                    visible: !!page.agent.code
                    TextField { readOnly: true; font.family: "monospace"; text: page.agent.code ?? ""; Layout.fillWidth: true }
                    ActionButton { text: labels.copy; onClicked: services.copy(page.agent.code) }
                }
                RowLayout {
                    visible: page.agent.status === "approval"
                    ActionButton { text: labels.approve; onClicked: page.send("approve") }
                    ActionButton { text: labels.deny; onClicked: page.send("deny") }
                }
                ActionButton {
                    visible: page.signedIn; enabled: !page.busy
                    highlighted: !page.connected
                    text: page.connected ? labels.endSession : labels.enableAgent
                    onClicked: page.send(page.connected ? "disconnect" : "connect")
                }
            }
            ColumnLayout {
                Layout.fillWidth: true; spacing: 12; visible: page.screen === "settings" && !page.failed
                Label { text: labels.updates; font.pixelSize: 18; font.bold: true }
                Label { text: "Anki Streak · " + catalog.version }
                Toggle {
                    text: labels.autoUpdates; checked: page.prefs.automatic
                    onToggled: { page.prefs.automatic = checked; page.schedule() }
                }
                Label {
                    Layout.fillWidth: true; wrapMode: Text.Wrap; textFormat: Text.PlainText
                    text: (labels[page.update.status === "current" ? "currentVersion" : page.update.status] ?? "")
                        + (page.update.version ? " · " + page.update.version : "")
                }
                ActionButton {
                    highlighted: true
                    enabled: page.update.status !== "checking"
                    text: page.update.status === "installed" ? labels.restart
                        : ["available", "staged"].includes(page.update.status) ? labels.install : labels.checkUpdates
                    onClicked: {
                        if (page.update.status === "installed") backend.restart()
                        else page.send(["available", "staged"].includes(page.update.status) ? "install" : "check")
                    }
                }
            }
        }
    }
    Dialog {
        id: prompt
        parent: Overlay.overlay
        anchors.centerIn: parent
        width: Math.min(420, page.width - 32)
        modal: true
        title: page.confirmation === "accept" ? labels.addFriend : page.confirmation === "remove" ? labels.removeConfirm : labels.deleteAccount
        contentItem: Label {
            textFormat: Text.PlainText; wrapMode: Text.Wrap
            text: page.confirmation === "delete" ? labels.deleteConfirm : page.subject
        }
        footer: DialogButtonBox {
            ActionButton { text: labels.cancel; onClicked: prompt.close() }
            ActionButton {
                text: page.confirmation === "accept" ? labels.addFriend : page.confirmation === "remove" ? labels.remove : labels.deleteAccount
                onClicked: { prompt.close(); page.friends(page.confirmation, page.argument) }
            }
        }
    }
}
