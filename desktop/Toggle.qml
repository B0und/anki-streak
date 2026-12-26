import QtQuick
import QtQuick.Controls.Basic

Switch {
    id: control
    indicator: Rectangle {
        x: control.leftPadding
        y: (control.height - height) / 2
        implicitWidth: 36; implicitHeight: 21
        radius: 11
        color: control.checked ? control.palette.highlight : "#bccac4"
        border.color: control.palette.text
        border.width: control.visualFocus ? 2 : 0
        Rectangle {
            x: control.checked ? 18 : 3
            y: 3; width: 15; height: 15; radius: 8
            color: "white"
        }
    }
}
