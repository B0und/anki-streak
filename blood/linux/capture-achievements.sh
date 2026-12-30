#!/usr/bin/env bash
# A private offscreen window uses the normal Blood Linux renderer. Readback is
# streamed to the encoder. No application profile or device connection is used.
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$root"
out=$root/target/achievement-review
wgpu=$(realpath -m -- "${WGPU_PREFIX:-/usr/local}")
mkdir -p "$out/fonts"
for path in include/webgpu/wgpu.h include/webgpu/webgpu.h lib/libwgpu_native.so; do
    if [[ ! -f $wgpu/$path ]]; then
        echo "Set WGPU_PREFIX to an unpacked wgpu-native v29 release. Missing $wgpu/$path" >&2
        exit 1
    fi
done

sdk=()
if [[ $wgpu != /usr/local ]]; then
    sdk=(bwrap --dev-bind / / --ro-bind "$wgpu/include" /usr/local/include
         --ro-bind "$wgpu/lib" /usr/local/lib --)
fi
blood pkg fetch --frozen
BLOOD_CC="$root/blood/linux/wgpu-cc.sh" "${sdk[@]}" blood build streak.app.capture.main --frozen -o "$out/capture"
export LD_LIBRARY_PATH="$wgpu/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export FONTCONFIG_FILE="$out/fonts.conf"
cat > "$FONTCONFIG_FILE" <<EOF
<fontconfig>
  <dir>$root/blood/fonts</dir>
  <cachedir>$out/fonts</cachedir>
</fontconfig>
EOF

# The hashes are from raw frames before lossy encoding. Demand motion, a
# settled final pose, and the complete 3-second stream for every treatment.
input=(-f rawvideo -pixel_format bgra -video_size 1080x2280 -framerate 60 -i pipe:0)
names=(medal orbit bloom)
for index in "${!names[@]}"; do
    base="$out/${names[index]}"
    "$out/capture" "$index" 180 360 760 en award 3 |
        ffmpeg -y -v error "${input[@]}" -map 0:v -f framemd5 "$base.frames" \
            -map 0:v -vf 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p' \
            -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
            -an -c:v libx264 -preset medium -crf 16 -movflags +faststart "$base.mp4"
    awk -v file="$base.mp4" '!/^#/ {
        total++
        seen[$NF] = 1
        if (total >= 166) ending[$NF] = 1
    } END {
        print file, total, "frames,", length(seen), "distinct"
        if (total != 180 || length(seen) < 100 || length(ending) != 1) exit 1
    }' "$base.frames"
    ffmpeg -y -v error -i "$base.mp4" -vf \
        "select='not(mod(n,12))',crop=iw:iw:0:ih*0.135,scale=256:-1,tile=5x3:padding=1" \
        -frames:v 1 "$base-sheet.png"
    # Sample the same renderer with reduced motion. The first frame must
    # already show the resting artwork and remain identical on every tick.
    "$out/capture" "$index" 16 360 760 en still 3 |
        ffmpeg -y -v error "${input[@]}" -map 0:v -f framemd5 "$base-still.frames" \
            -map 0:v -frames:v 1 "$base-still.png"
    awk -v file="$base-still.png" '!/^#/ {total++; seen[$NF] = 1} END {
        print file, total, "frames,", length(seen), "distinct"
        if (total != 16 || length(seen) != 1) exit 1
    }' "$base-still.frames"
done
ffmpeg -y -v error -i "$out/medal.mp4" -i "$out/orbit.mp4" -i "$out/bloom.mp4" \
    -filter_complex '[0:v][1:v][2:v]hstack=inputs=3,scale=1620:1140:flags=lanczos' \
    -an -c:v libx264 -preset medium -crf 17 -movflags +faststart "$out/comparison.mp4"
for page in progress evidence empty; do
    "$out/capture" 0 1 360 760 en "$page" 3 |
        ffmpeg -y -v error "${input[@]}" -frames:v 1 "$out/$page.png"
done
# A taller viewport keeps the full legacy explanation above the tab bar.
for page in legacy preview; do
    "$out/capture" 0 1 360 980 en "$page" 3 |
        ffmpeg -y -v error -f rawvideo -pixel_format bgra -video_size 1080x2940 \
            -framerate 60 -i pipe:0 -frames:v 1 "$out/$page.png"
done
for page in legacy evidence; do
    ffmpeg -v error -y -i "$out/$page.png" -vf scale=432:-1:flags=lanczos -frames:v 1 "$out/$page-review.png"
done
