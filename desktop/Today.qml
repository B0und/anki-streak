import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ColumnLayout {
    id: page
    required property var study
    required property var prefs
    required property var portrait
    required property var colors
    required property bool busy
    signal refresh()
    readonly property bool ready: study.kind === "ready"
    property bool launchFailed: false
    spacing: 20

    RowLayout {
        Layout.fillWidth: true
        Label { text: labels.today; font.pixelSize: 28; font.bold: true; Layout.fillWidth: true }
        Rectangle { width: 8; height: 8; radius: 4; color: page.ready ? "#32b58d" : "#c59245" }
        Label {
            text: page.busy ? labels.refreshing : page.ready ? labels.connected : labels.disconnectedAnki
            font.pixelSize: 12; color: page.colors.muted
        }
        ToolButton {
            enabled: !page.busy
            Accessible.name: labels.refresh
            ToolTip.visible: hovered
            ToolTip.text: labels.refresh
            implicitWidth: 32; implicitHeight: 32
            Glyph { anchors.centerIn: parent; name: "refresh"; ink: page.colors.muted; size: 17 }
            onClicked: page.refresh()
        }
    }
    Rectangle {
        id: hero
        Layout.fillWidth: true
        implicitHeight: Math.min(214, Math.max(175, width * 0.294))
        radius: 18
        gradient: Gradient {
            orientation: Gradient.Horizontal
            GradientStop { position: 0; color: Qt.lighter(page.colors.hero, 1.07) }
            GradientStop { position: 1; color: page.colors.line }
        }
        Canvas {
            anchors.fill: parent
            onPaint: {
                const ctx = getContext("2d")
                ctx.reset()
                ctx.roundedRect(0, 0, width, height, hero.radius, hero.radius)
                ctx.clip()
                for (let i = 0; i < 3; i++) {
                    ctx.beginPath()
                    ctx.arc(width * 0.83, height * 1.35, width * (0.32 + i * 0.065), 0, Math.PI * 2)
                    ctx.lineWidth = width * 0.064
                    ctx.strokeStyle = "rgba(255,255,255," + (0.19 - i * 0.045) + ")"
                    ctx.stroke()
                }
            }
        }
        Image {
            anchors.bottom: parent.bottom
            anchors.right: parent.right
            anchors.rightMargin: 12
            width: parent.width * 0.46; height: parent.height - 6
            fillMode: Image.PreserveAspectFit
            verticalAlignment: Image.AlignBottom
            readonly property string asset: page.ready && page.study.today > 0 ? page.portrait.happy : page.portrait.waiting
            source: page.portrait.palette ? asset : "qrc:/" + asset + ".webp"
            mipmap: true
        }
        Column {
            anchors.verticalCenter: parent.verticalCenter
            x: 22; width: parent.width / 2 - x
            Label {
                text: page.ready ? page.study.today : "–"
                font.pixelSize: 54; font.bold: true
                width: parent.width; fontSizeMode: Text.HorizontalFit
            }
            Label {
                width: parent.width
                text: labels.reviewedToday
                font.pixelSize: 17; font.bold: true
                fontSizeMode: Text.HorizontalFit
            }
            Item { height: 14; width: 1 }
            ActionButton {
                id: studyButton
                highlighted: true
                text: labels.studyNow
                padding: 11; horizontalPadding: 16
                contentItem: Row {
                    spacing: 8
                    Glyph { name: "play"; ink: page.colors.onAccent; size: 17 }
                    Label { text: studyButton.text; color: page.colors.onAccent; font.bold: true; font.pixelSize: page.width < 490 ? 12 : 13 }
                }
                onClicked: page.launchFailed = !backend.openAnki()
            }
        }
    }
    Label {
        Layout.fillWidth: true; wrapMode: Text.Wrap
        visible: page.launchFailed || (!page.ready && !page.busy)
        text: page.launchFailed ? labels.launchFailed : labels.offline
    }
    RowLayout {
        visible: page.ready
        Layout.fillWidth: true; spacing: 0
        Repeater {
            model: [
                { icon: "flame", title: labels.dayStreak, count: page.study.streak, target: "" },
                { icon: "sparkle", title: labels.newToday, count: page.study.newToday, target: page.prefs.newTarget },
                { icon: "layers", title: labels.reviews, count: page.study.today, target: page.prefs.reviewTarget }
            ]
            RowLayout {
                required property var modelData
                required property int index
                Layout.fillWidth: true; Layout.preferredWidth: 1
                spacing: page.width < 490 ? 8 : 16
                Rectangle { visible: parent.index > 0; color: "#dce7e1"; Layout.fillHeight: true; implicitWidth: 1 }
                Column {
                    Layout.fillWidth: true; spacing: 3
                    Row {
                        spacing: 6
                        Glyph { name: modelData.icon; ink: page.colors.accent; size: 16 }
                        Label { text: modelData.title; color: page.colors.muted; font.pixelSize: page.width < 490 ? 12 : 13 }
                    }
                    Row {
                        spacing: 6
                        Label { id: value; text: modelData.count ?? "–"; font.pixelSize: 24; font.bold: true }
                        Label {
                            anchors.baseline: value.baseline
                            color: page.colors.muted
                            text: modelData.target ? "/ " + modelData.target : ""
                        }
                    }
                }
            }
        }
    }
    Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: "#dce7e1"; visible: page.ready }
    ColumnLayout {
        visible: page.ready
        Layout.fillWidth: true; spacing: 12
        RowLayout {
            Label { text: labels.activity; font.bold: true; font.pixelSize: 17; Layout.fillWidth: true }
            Label { text: labels.historyPeriod; color: page.colors.muted; font.pixelSize: 12 }
        }
        Grid {
            id: history
            Layout.fillWidth: true
            readonly property var counts: page.study.history?.counts.slice(6 - page.study.history.todayRow) ?? []
            readonly property var thresholds: {
                const sorted = counts.filter(n => n > 0).sort((a,b) => a - b)
                return [0.45, 0.72, 0.9].map(p => sorted[Math.floor((sorted.length - 1) * p)] || 0)
            }
            rows: 7; flow: Grid.TopToBottom; spacing: 4
            Repeater {
                model: history.counts
                Rectangle {
                    required property int modelData
                    required property int index
                    width: (history.width + history.spacing) / catalog.policy.historyWeeks - history.spacing
                    height: 12; radius: 3
                    color: page.colors.heat[modelData ? 1 + history.thresholds.filter(n => modelData > n).length : 0]
                    border.width: index === history.counts.length - 1 || hover.hovered ? 1 : 0
                    border.color: page.colors.accent
                    ToolTip.visible: hover.hovered
                    ToolTip.text: labels.widgetReviewCount.replace("{count}", modelData)
                    HoverHandler { id: hover }
                }
            }
        }
    }
}
