#!/usr/bin/env bash
set -euo pipefail

tag=${1:?Usage: scripts/publish-release.sh TAG path/to/release-notes.md}
notes=${2:?Provide a release notes file}

info=$(bun scripts/release-info.ts --tag "$tag")
track=$(jq -r '.track.id' <<<"$info")
apk_name=$(jq -r '.track.apk' <<<"$info")
metadata_path=$(jq -r '.track.metadata' <<<"$info")
updater=$(jq -r '.track.updater' <<<"$info")
size_check=$(jq -r '.track.apkSizeCheck // empty' <<<"$info")
stable=$(jq -r '.channel == "stable"' <<<"$info")

apk="dist/$tag/$apk_name"
[[ -s "$apk" && -s "$notes" ]]

tag_commit=$(git rev-parse "refs/tags/$tag^{commit}")
if [[ "$stable" == true ]]; then
  git merge-base --is-ancestor "$tag_commit" HEAD
else
  [[ "$(git rev-parse "$tag_commit^")" == "$(git rev-parse HEAD)" ]]
fi
git show "$tag_commit:.github/workflows/publish-release.yml" >/dev/null
git show "$tag_commit:release-tracks.json" >/dev/null
git show "$tag_commit:$metadata_path" >/dev/null

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
metadata_file="$work/metadata.json"
git show "$tag_commit:$metadata_path" > "$metadata_file"
bun scripts/check-release.ts --tag "$tag" --metadata "$metadata_file"
if [[ -n "$size_check" ]]; then
  bun "$size_check" "$apk"
fi
if [[ "$updater" == nsh ]]; then
  bun scripts/check-ota.ts --track "$track" --metadata "$metadata_file" "dist/$tag"
fi

if [[ "$stable" == true ]]; then
  git push --atomic origin "HEAD:refs/heads/main" "refs/tags/$tag"
else
  git push origin "refs/tags/$tag"
fi

staging_dir="$work/staging"
mkdir -p "$staging_dir"
export GIT_INDEX_FILE="$staging_dir/index"
git read-tree "$tag_commit"
git update-index --add --cacheinfo 100644,"$(git hash-object -w "$apk")",.release/"$apk_name"
checksum=$(sha256sum "$apk")
checksum_blob=$(printf '%s  %s\n' "${checksum%% *}" "$apk_name" | git hash-object -w --stdin)
git update-index --add --cacheinfo 100644,"$checksum_blob",.release/SHA256SUMS.txt
git update-index --add --cacheinfo 100644,"$(git hash-object -w "$notes")",.release/release-notes.md
if [[ "$updater" == nsh ]]; then
  for file in latest.json latest.json.sig interface.nshpkg; do
    git update-index --add --cacheinfo 100644,"$(git hash-object -w "dist/$tag/$file")",.release/"$file"
  done
fi
staging_commit=$(git commit-tree "$(git write-tree)" -p "$tag_commit" -m "Stage signed APK for $tag")
staging_ref="refs/heads/release-assets/$tag"
previous_staging=$(git ls-remote origin "$staging_ref" | cut -f1)
git push --force-with-lease="$staging_ref:$previous_staging" origin "$staging_commit:$staging_ref"
