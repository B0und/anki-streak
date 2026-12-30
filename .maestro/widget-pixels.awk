# Input is the debug journey's process-scoped BloodWidget logcat stream.
# The latest launcher frame at this logical size must match the latest
# non-trial preview, including its density, pixel size and salted RGBA hash.
$1 == "begin" {
    delete layer
    selected = ""
    next
}
NF == 5 && $2 ~ /^[0-9]+x[0-9]+$/ && $3 ~ /^@[0-9]+$/ && $4 ~ /^[0-9]+x[0-9]+$/ && length($5) == 64 && $5 ~ /^[a-f0-9]+$/ {
    if ($1 == "launcher") layer[$2] = $3 " " $4 " " $5
    if ($1 == "preview") {
        selected = $2
        expected = $3 " " $4 " " $5
        size = $2 " " $3 " " $4
    }
}
END {
    if (selected == "") { print "Missing pinned widget preview. Check the debug build and home screen."; exit 1 }
    if (!(selected in layer)) { print "Missing launcher frame for " selected; exit 1 }
    if (layer[selected] != expected) { print "Launcher frame differs from the preview at " size; exit 1 }
    print "Identical preview and launcher RGBA buffers at " size
}
