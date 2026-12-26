import QtQuick
import QtQuick.Controls.Basic

Button {
    id: control
    padding: 9
    horizontalPadding: 14
    font.weight: Font.DemiBold
    opacity: enabled ? 1 : 0.55
    background: Rectangle {
        radius: 9
        color: control.highlighted ? control.palette.highlight : control.palette.button
        border.color: control.palette.highlight
        border.width: control.visualFocus ? 2 : 0
        Rectangle {
            anchors.fill: parent; radius: parent.radius; color: control.palette.text
            opacity: control.down ? 0.14 : control.hovered ? 0.07 : 0
        }
    }
    contentItem: Text {
        text: control.text
        font: control.font
        color: control.highlighted ? control.palette.highlightedText : control.palette.buttonText
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
    }
}
