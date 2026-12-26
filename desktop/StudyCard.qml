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
    readonly property var summary: labels.summary[quests ? "quests" : first ? "first" : pulse ? "pulse" : week ? "week" : "default"]
    readonly property color ink: pulse ? theme.pulse.hero : theme.accent
    readonly property var metrics: catalog.widgetLayout
    readonly property bool daily: ready && !prefs.tall && layout === "current"
    readonly property bool week: ready && prefs.tall && layout === "current"
    // Logical Android sizes for the reference Compact and Tall cards.
    readonly property real unit: prefs.tall ? Math.min(width / 356, height / 210)
                                            : Math.min(width / 304, height / 132)
    readonly property real inset: metrics.cardMargin * unit
    readonly property real footer: (pulse ? 40 : week ? metrics.weekFooterHeight
        : quests && prefs.tall && ready ? metrics.questFooterHeight : 0) * unit
    readonly property real bodyHeight: height - footer
    readonly property color muted: "#bdb5ab"
    implicitWidth: 380
    implicitHeight: prefs.tall ? 225 : 165
    layer.enabled: GraphicsInfo.api !== GraphicsInfo.Software
    layer.effect: MultiEffect {
        maskEnabled: true
        maskSource: clipShape
    }
    Rectangle {
        id: clipShape
        visible: false
        layer.enabled: card.layer.enabled
        anchors.fill: parent
        radius: card.metrics.cardRadius * card.unit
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
            height: card.footer
            color: card.theme.pulse.footer
            bottomLeftRadius: parent.radius
            bottomRightRadius: parent.radius
        }
    }
    Image {
        anchors.right: parent.right
        anchors.rightMargin: card.week ? card.inset : card.metrics.portraitEndPadding * card.unit
        anchors.bottom: parent.bottom
        anchors.bottomMargin: card.footer
        height: card.bodyHeight - card.metrics.imageHeightInset * card.unit
        width: card.week ? (card.width - 2 * card.inset - card.metrics.weekPortraitGap * card.unit)
                            * (1 - card.metrics.weekWidthFactor)
                         : card.width * card.metrics.compactImageWidthFactor - card.metrics.portraitFitInset * card.unit
        horizontalAlignment: Image.AlignRight
        readonly property string asset: card.happy ? card.portrait.happy : card.portrait.waiting
        source: card.portrait.palette ? asset : "qrc:/" + asset + ".webp"
        fillMode: Image.PreserveAspectFit
        verticalAlignment: Image.AlignBottom
        mipmap: true
    }
    component Metric: Text {
        id: metric
        font.family: "Roboto"
        fontSizeMode: Text.HorizontalFit
        minimumPixelSize: 8
        width: parent.width
        color: card.muted
        // Align visible ink rather than the side bearings of individual digits.
        readonly property real inkTop: baselineOffset + measure.tightBoundingRect.y
        x: -measure.tightBoundingRect.x
        TextMetrics { id: measure; font: metric.font; text: metric.text }
    }
    Item {
        x: card.inset
        width: card.width * (1 - card.metrics.compactImageWidthFactor) - x
        height: card.bodyHeight
        readonly property real groupHeight: count.font.pixelSize + caption.font.pixelSize * card.metrics.captionHeightFactor
        readonly property real detailHeight: detail.visible
            ? detail.height + (card.week ? card.metrics.weekGap : card.metrics.secondaryTop) * card.unit : 0
        readonly property real averagesHeight: averages.visible ? averages.height + card.metrics.averagesTop * card.unit : 0
        Metric {
            id: count
            y: (parent.height - parent.groupHeight - parent.detailHeight - parent.averagesHeight) / 2 - (card.week ? card.metrics.weekAreaGap * card.unit : 0)
            color: card.pulse ? card.ink : "#fffdf8"
            font.pixelSize: Math.min((card.prefs.tall ? card.metrics.numberMaxTall : card.metrics.numberMaxCompact) * card.unit,
                                     parent.height * (card.pulse ? card.metrics.pulseFontHeightFactor : card.metrics.valueHeightFactor))
            font.bold: true
            text: !card.ready ? "–" : card.quests ? card.study.progress.completed + "/4" : card.first ? card.study.streak : card.study.today
        }
        Metric {
            id: caption
            y: count.y + count.baselineOffset + Math.round(count.font.pixelSize * 0.11) - inkTop
            font.pixelSize: card.metrics.labelSize * card.unit
            text: card.ready ? card.summary.caption : card.study.kind === "loading" ? labels.refreshing : "AnkiConnect"
        }
        Metric {
            id: detail
            visible: !card.pulse && text.length > 0
            y: card.week ? parent.height - height - card.metrics.weekGap * card.unit
                         : count.y + parent.groupHeight + card.metrics.secondaryTop * card.unit
            color: card.ink
            font.pixelSize: card.metrics.secondarySize * card.unit
            font.bold: true
            text: card.ready ? card.summary.secondary.replace("{today}", card.study.today).replace("{streak}", card.study.streak)
                : card.study.streak !== undefined ? labels.widgetStreak.replace("{count}", card.study.streak) : ""
        }
        Metric {
            id: averages
            visible: card.daily
            y: detail.y + detail.height + card.metrics.averagesTop * card.unit
            font.pixelSize: card.metrics.averagesSize * card.unit
            text: card.daily ? labels.widgetAverages.replace("{reviews}", card.study.dailyReviewed).replace("{learned}", card.study.dailyLearned) : ""
        }
    }
    Rectangle {
        visible: card.week
        y: card.bodyHeight
        width: card.width; height: card.unit
        color: card.ink; opacity: card.metrics.weekDividerOpacity
    }
    Row {
        x: card.inset
        y: card.bodyHeight + (1 + card.metrics.weekRowTop) * card.unit
        width: card.width - 2 * x
        spacing: card.metrics.weekBarGap * card.unit
        Repeater {
            model: card.week ? labels.weekdays : []
            Column {
                required property string modelData
                required property int index
                readonly property var history: card.study.history
                readonly property int ago: (history?.todayRow ?? -1) - index
                readonly property bool reviewed: ago === 0 ? card.study.today > 0
                    : ago > 0 && history.counts[history.counts.length - ago - 1] > 0
                width: (parent.width - 6 * parent.spacing) / 7
                spacing: card.metrics.weekLabelTop * card.unit
                Rectangle {
                    width: parent.width; height: card.metrics.weekBarHeight * card.unit
                    color: parent.ago === 0 && !parent.reviewed ? "transparent" : card.ink
                    border.color: card.ink
                    border.width: parent.ago === 0 ? 1 : 0
                    opacity: parent.ago < 0 ? card.metrics.weekFutureAlpha / 255
                        : parent.reviewed || parent.ago === 0 ? 1 : card.metrics.weekMissedAlpha / 255
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    color: parent.ago === 0 ? "#d4ccc0" : card.muted
                    text: parent.modelData
                    font.family: "Roboto"
                    font.bold: parent.ago === 0
                    font.pixelSize: card.metrics.weekLabelSize * card.unit
                }
            }
        }
    }
    Row {
        visible: card.quests && card.prefs.tall && card.ready
        anchors.bottom: parent.bottom
        anchors.bottomMargin: (card.footer - height) / 2
        Repeater {
            model: [labels.shortReviews, labels.newCards]
            Text {
                required property int index
                required property string modelData
                width: card.width / 2
                horizontalAlignment: Text.AlignHCenter
                color: card.ink
                font.family: "Roboto"
                font.pixelSize: card.metrics.questFont * card.unit
                text: modelData + "  " + (index ? card.study.newToday + " / " + card.prefs.newTarget
                    : card.study.today + " / " + card.prefs.reviewTarget)
            }
        }
    }
    Row {
        visible: card.pulse
        anchors.bottom: parent.bottom
        anchors.bottomMargin: (card.footer - height) / 2
        Repeater {
            model: labels.pulseLabels
            Column {
                required property string modelData
                required property int index
                width: card.width / 3
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    color: card.theme.pulse.value
                    font.family: "Roboto"
                    font.pixelSize: card.metrics.pulseNumberMax * card.unit
                    font.bold: true
                    text: card.ready ? [card.study.streak, card.study.dailyReviewed, card.study.dailyLearned][parent.index] : "–"
                }
                Text {
                    anchors.horizontalCenter: parent.horizontalCenter
                    color: card.theme.pulse.label
                    font.family: "Roboto"
                    font.pixelSize: card.metrics.pulseLabelMax * card.unit
                    text: parent.modelData
                }
            }
        }
    }
}
