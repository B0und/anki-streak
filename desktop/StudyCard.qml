import QtQuick
import QtQuick.Effects

Item {
    id: card
    required property var study
    required property var prefs
    required property var characters
    readonly property var portrait: characters[prefs.character] ?? characters.miku
    readonly property var theme: catalog.themes[portrait.palette ?? prefs.character] ?? catalog.themes.miku
    property bool happy: ready && study.today > 0
    readonly property bool ready: study.kind === "ready"
    readonly property string layout: prefs.tall ? prefs.tallLayout : prefs.compactLayout
    readonly property bool pulse: layout === "studyPulse"
    readonly property bool quests: layout === "dailyQuests"
    readonly property bool first: layout === "first"
    readonly property var summary: labels.summary[quests ? "quests" : first ? "first" : pulse ? "pulse" : "default"]
    readonly property color ink: pulse ? theme.pulse.hero : theme.accent
    readonly property int inset: catalog.widgetLayout.cardMargin
    readonly property bool daily: ready && !prefs.tall && layout === "current"
    readonly property var metrics: catalog.widgetLayout
    // The compact launcher reference is 796 × 345 pixels at 420 dpi.
    readonly property real unit: Math.min(width / 796, height / 345) * 420 / 160
    implicitWidth: 380
    readonly property bool week: prefs.tall && layout === "current"
    readonly property int footer: pulse ? 50 : week || (quests && prefs.tall) ? 58 : 0
    implicitHeight: prefs.tall ? 244 : 165
    layer.enabled: daily && GraphicsInfo.api !== GraphicsInfo.Software
    layer.effect: MultiEffect {
        maskEnabled: true
        maskSource: clipShape
    }
    Rectangle {
        id: clipShape
        visible: false
        layer.enabled: card.layer.enabled
        anchors.fill: parent
        radius: card.daily ? height * 0.18 : card.metrics.cardRadius
    }
    Rectangle {
        anchors.fill: parent
        radius: clipShape.radius
        color: card.pulse ? card.theme.pulse.surface : card.theme.card
        opacity: 1 - card.prefs.transparency / 100
        Rectangle {
            visible: card.pulse
            anchors.bottom: parent.bottom
            width: parent.width
            height: 50
            color: card.theme.pulse.footer
            bottomLeftRadius: parent.radius
            bottomRightRadius: parent.radius
        }
    }
    Image {
        anchors.right: parent.right
        anchors.rightMargin: card.metrics.portraitEndPadding * (card.daily ? card.unit : 1)
        anchors.bottom: parent.bottom
        anchors.bottomMargin: card.footer
        height: parent.height - anchors.bottomMargin - 6
        width: card.daily ? parent.width * card.metrics.compactImageWidthFactor - card.metrics.portraitFitInset * card.unit
                          : parent.width * 0.48
        readonly property string asset: card.happy ? card.portrait.happy : card.portrait.waiting
        source: card.portrait.palette ? asset : "qrc:/" + asset + ".webp"
        fillMode: Image.PreserveAspectFit
        verticalAlignment: Image.AlignBottom
        mipmap: true
    }
    // Compact Daily Progress uses the launcher’s four text rows at the Android reference density.
    Repeater {
        model: card.daily ? [
            [card.study.today, 0.248, card.metrics.numberMaxCompact, "#fffdf8", true],
            [card.summary.caption, 0.54, card.metrics.labelSize, "#ddd7cf", false],
            [card.summary.secondary.replace("{streak}", card.study.streak), 0.797, card.metrics.secondarySize, card.ink, true],
            [labels.widgetAverages.replace("{reviews}", card.study.dailyReviewed).replace("{learned}", card.study.dailyLearned),
                0.94, card.metrics.averagesSize, "#ddd7cf", false]
        ] : []
        Text {
            required property var modelData
            x: card.inset * card.unit
            y: parent.height * modelData[1] - height / 2
            width: parent.width * (1 - card.metrics.compactImageWidthFactor) - x
            text: modelData[0]
            font.family: "Roboto"
            font.pixelSize: modelData[2] * card.unit
            font.bold: modelData[4]
            fontSizeMode: Text.HorizontalFit
            minimumPixelSize: 8
            color: modelData[3]
        }
    }
    Column {
        visible: !card.daily
        x: card.inset
        width: parent.width * 0.5 - x
        anchors.verticalCenter: parent.verticalCenter
        anchors.verticalCenterOffset: -card.footer / 2
        spacing: 2
        Text {
            width: parent.width
            color: card.ink
            font.pixelSize: card.height < 150 ? 39 : card.pulse ? 50 : 58
            font.bold: true
            fontSizeMode: Text.HorizontalFit
            minimumPixelSize: 24
            text: !card.ready ? "–" : card.quests ? card.study.progress.completed + "/4" : card.first ? card.study.streak : card.study.today
        }
        Text {
            width: parent.width
            color: card.ink
            font.pixelSize: 16
            font.weight: Font.DemiBold
            fontSizeMode: Text.HorizontalFit
            text: card.ready ? card.summary.caption : card.study.kind === "loading" ? labels.refreshing : "AnkiConnect"
        }
        Text {
            visible: !card.pulse
            width: parent.width
            color: card.ink
            font.pixelSize: 14
            fontSizeMode: Text.HorizontalFit
            text: card.ready ? card.summary.secondary.replace("{today}", card.study.today).replace("{streak}", card.study.streak)
                : card.study.streak !== undefined ? labels.widgetStreak.replace("{count}", card.study.streak) : ""
        }
        Text {
            visible: card.week
            width: parent.width
            color: card.ink
            font.pixelSize: 12
            fontSizeMode: Text.HorizontalFit
            text: labels.widgetAverages.replace("{reviews}", card.study.dailyReviewed).replace("{learned}", card.study.dailyLearned)
        }
    }
    Row {
        visible: card.week && card.ready
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 12
        Repeater {
            model: labels.weekdays
            Column {
                required property string modelData
                required property int index
                readonly property var history: card.study.history
                readonly property int ago: (history?.todayRow ?? -1) - index
                width: card.width / 7
                spacing: 4
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    color: card.ink
                    text: parent.modelData
                    font.pixelSize: 12
                }
                Rectangle {
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: 18; height: 18; radius: 9
                    color: parent.ago >= 0 && parent.history.counts[parent.history.counts.length - parent.ago - 1] > 0 ? card.ink : "transparent"
                    border.color: card.ink
                    border.width: parent.ago === 0 ? 2 : 1
                    opacity: parent.ago < 0 ? 0.25 : 1
                }
            }
        }
    }
    Row {
        visible: card.quests && card.prefs.tall && card.ready
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 18
        Repeater {
            model: [labels.shortReviews, labels.newCards]
            Text {
                required property int index
                required property string modelData
                width: card.width / 2
                horizontalAlignment: Text.AlignHCenter
                color: card.ink
                font.pixelSize: 15
                text: modelData + "  " + (index ? card.study.newToday + " / " + card.prefs.newTarget
                    : card.study.today + " / " + card.prefs.reviewTarget)
            }
        }
    }
    Row {
        visible: card.pulse
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 6
        Repeater {
            model: labels.pulseLabels
            Column {
                required property string modelData
                required property int index
                width: card.width / 3
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    color: card.theme.pulse.value
                    font.pixelSize: 17
                    font.bold: true
                    text: card.ready ? [card.study.streak, card.study.dailyReviewed, card.study.dailyLearned][parent.index] : "–"
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    color: card.theme.pulse.label
                    font.pixelSize: 12
                    text: parent.modelData
                }
            }
        }
    }
}
