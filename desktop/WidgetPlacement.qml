import QtQuick

Item {
    id: frame
    required property var prefs
    required property var study
    required property var characters
    signal openApp()

    // Position is relative to the space left after fitting the selected card.
    readonly property size saved: prefs.tall ? prefs.tallSize : prefs.compactSize
    readonly property real availableWidth: Math.max(1, (parent.width || Screen.width) - 40)
    readonly property real availableHeight: Math.max(1, (parent.height || Screen.height) - 40)
    readonly property real minWidth: Math.ceil(card.implicitWidth * 0.8)
    readonly property real minHeight: Math.ceil(card.implicitHeight * 0.8)
    readonly property rect resting: {
        const w = Math.min(availableWidth, Math.max(minWidth, saved.width || card.implicitWidth))
        const h = Math.min(availableHeight, Math.max(minHeight, saved.height || card.implicitHeight))
        return Qt.rect(Math.round(prefs.position.x * (availableWidth - w)),
                       Math.round(prefs.position.y * (availableHeight - h)), w, h)
    }
    readonly property rect bounds: drag.active ? translated(drag.persistentTranslation) : resting
    // Keep fast drags inside the Wayland input region until release.
    readonly property rect hitArea: drag.active || (tap.pressed && !prefs.positionLocked)
        ? Qt.rect(0, 0, parent.width, parent.height) : Qt.rect(x, y, width, height)
    x: 20 + bounds.x
    y: 20 + bounds.y
    width: bounds.width
    height: bounds.height

    function snap(value, travel) {
        if (value <= 16) return 0
        if (value >= travel - 16) return travel
        return value
    }
    function translated(delta) {
        const r = resting
        const dx = Math.round(delta.x), dy = Math.round(delta.y)
        if (!drag.corner) {
            return Qt.rect(snap(r.x + dx, availableWidth - r.width),
                           snap(r.y + dy, availableHeight - r.height), r.width, r.height)
        }
        const left = drag.corner & Qt.LeftEdge, top = drag.corner & Qt.TopEdge
        const w = Math.min(left ? r.x + r.width : availableWidth - r.x,
                           Math.max(minWidth, r.width + (left ? -dx : dx)))
        const h = Math.min(top ? r.y + r.height : availableHeight - r.y,
                           Math.max(minHeight, r.height + (top ? -dy : dy)))
        return Qt.rect(left ? r.x + r.width - w : r.x, top ? r.y + r.height - h : r.y, w, h)
    }
    function cornerAt(point) {
        const side = point.x < 26 ? Qt.LeftEdge : point.x >= width - 26 ? Qt.RightEdge : 0
        const end = point.y < 26 ? Qt.TopEdge : point.y >= height - 26 ? Qt.BottomEdge : 0
        return side && end ? side | end : 0
    }
    function cursor(corner) {
        if (!corner) return drag.active ? Qt.ClosedHandCursor : Qt.OpenHandCursor
        return corner === (Qt.LeftEdge | Qt.TopEdge) || corner === (Qt.RightEdge | Qt.BottomEdge)
            ? Qt.SizeFDiagCursor : Qt.SizeBDiagCursor
    }
    StudyCard {
        id: card
        study: frame.study; prefs: frame.prefs; characters: frame.characters
        transformOrigin: Item.TopLeft
        scale: Math.min(frame.width / implicitWidth, frame.height / implicitHeight)
        width: frame.width / scale
        height: frame.height / scale
    }
    Repeater {
        model: !frame.prefs.positionLocked && (hover.hovered || drag.active) ? 4 : 0
        Rectangle {
            required property int index
            width: 12; height: 12; radius: 6
            x: index % 2 ? frame.width - 19 : 7
            y: index >= 2 ? frame.height - 19 : 7
            color: "white"; border.width: 2; border.color: "#116954"
        }
    }
    TapHandler { id: tap; onTapped: frame.openApp() }
    HoverHandler {
        id: hover
        cursorShape: frame.prefs.positionLocked ? Qt.PointingHandCursor : frame.cursor(frame.cornerAt(point.position))
    }
    DragHandler {
        id: drag
        property int corner: 0
        enabled: !frame.prefs.positionLocked
        target: null
        cursorShape: frame.cursor(corner)
        onActiveChanged: {
            if (active) {
                const press = centroid.scenePressPosition
                corner = frame.cornerAt(Qt.point(press.x - 20 - frame.resting.x, press.y - 20 - frame.resting.y))
                return
            }
            const r = frame.translated(persistentTranslation)
            const travelX = frame.availableWidth - r.width, travelY = frame.availableHeight - r.height
            if (corner) {
                if (frame.prefs.tall) frame.prefs.tallSize = Qt.size(r.width, r.height)
                else frame.prefs.compactSize = Qt.size(r.width, r.height)
            }
            frame.prefs.position = Qt.point(travelX ? r.x / travelX : frame.prefs.position.x,
                                            travelY ? r.y / travelY : frame.prefs.position.y)
            persistentTranslation = Qt.vector2d(0, 0)
            frame.prefs.sync()
        }
    }
}
