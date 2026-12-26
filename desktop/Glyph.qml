import QtQuick

// Stroke icons inherit the active character's palette.
Image {
    required property string name
    required property color ink
    property int size: 20
    width: size
    height: size
    sourceSize: Qt.size(size * 2, size * 2)
    readonly property var paths: ({
        layers: "M2 7L12 2L22 7L12 12Z M2 12L12 17L22 12 M2 17L12 22L22 17",
        today: "M3 10L12 3L21 10V21H15V14H9V21H3Z",
        widget: "M3 4H21V20H3Z M3 9H21 M10 9V20",
        friends: "M15 21V19Q15 15 9 15Q3 15 3 19V21 M9 3A4 4 0 1 1 8.99 3 M16 4Q22 8 16 11 M18 15Q22 16 22 21",
        agent: "M5 7H19Q21 7 21 9V18Q21 20 19 20H5Q3 20 3 18V9Q3 7 5 7 M12 7V3H9 M8 12V15 M16 12V15 M1 13H3 M21 13H23",
        settings: "M3 6H7 M11 6H21 M9 4A2 2 0 1 1 8.99 4 M3 12H14 M18 12H21 M16 10A2 2 0 1 1 15.99 10 M3 18H6 M10 18H21 M8 16A2 2 0 1 1 7.99 16",
        refresh: "M20 5V10H15 M4 19V14H9 M20 10A8.3 8.3 0 0 0 4 9 M4 14A8.3 8.3 0 0 0 20 15",
        play: "M6 4L20 12L6 20Z",
        flame: "M12 2C19 9 20 11 20 14A8 8 0 1 1 6 9Q11 15 12 2Z",
        sparkle: "M10 4Q10 13 2 13Q10 13 10 22Q10 13 18 13Q10 13 10 4Z M18 2V8 M15 5H21",
        back: "M20 12H4 M11 5L4 12L11 19"
    })
    source: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="'
        + ink + '" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="' + paths[name] + '"/></svg>')
}
