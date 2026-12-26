import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ComboBox {
    id: control
    Layout.fillWidth: true
    Layout.preferredWidth: 180
    implicitHeight: 37
    leftPadding: 12
    background: Rectangle {
        color: control.palette.base
        border.color: control.visualFocus || control.hovered ? control.palette.highlight : "#cfddd7"
        radius: 8
    }
}
