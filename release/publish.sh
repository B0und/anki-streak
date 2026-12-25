#!/usr/bin/env bash
set -euo pipefail

tag=${1:?Usage: release/publish.sh TAG path/to/release-notes.md}
notes=${2:?Provide a release notes file}

info=$(bun release/info.ts --tag "$tag" --from-git --artifacts "dist/$tag")
apk_name=$(jq -r '.track.apk' <<<"$info")
updater=$(jq -r '.track.updater' <<<"$info")
size_check=$(jq -r '.track.apkSizeCheck // empty' <<<"$info")
stable=$(jq -r '.channel == "stable"' <<<"$info")
version=$(jq -r '.version' <<<"$info")
versioned_apk=$(jq -r '.versionedApk // empty' <<<"$info")
package=$(jq -r '.package // empty' <<<"$info")

apk="dist/$tag/$apk_name"
[[ -s "$apk" && -s "$notes" ]]
if [[ "$updater" == nsh ]]; then
  [[ -n "$versioned_apk" && -n "$package" ]]
  [[ -s "dist/$tag/$versioned_apk" && -s "dist/$tag/$package" ]]
  for file in latest.json latest.json.sig; do
    [[ -s "dist/$tag/$file" ]]
  done
fi

tag_commit=$(git rev-parse "refs/tags/$tag^{commit}")
if [[ "$stable" == true ]]; then
  git merge-base --is-ancestor "$tag_commit" HEAD
else
  [[ "$(git rev-parse "$tag_commit^")" == "$(git rev-parse HEAD)" ]]
fi
git show "$tag_commit:.github/workflows/publish-release.yml" >/dev/null

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
if [[ -n "$size_check" ]]; then
  bun "$size_check" "$apk"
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
  git update-index --add --cacheinfo 100644,"$(git hash-object -w "dist/$tag/$versioned_apk")",.release/"$versioned_apk"
  git update-index --add --cacheinfo 100644,"$(git hash-object -w "dist/$tag/$package")",.release/"$package"
  for file in latest.json latest.json.sig; do
    git update-index --add --cacheinfo 100644,"$(git hash-object -w "dist/$tag/$file")",.release/"$file"
  done
fi
staging_commit=$(git commit-tree "$(git write-tree)" -p "$tag_commit" -m "Stage signed APK for $tag")
staging_ref="refs/heads/release-assets/$tag"
previous_staging=$(git ls-remote origin "$staging_ref" | cut -f1)
git push --force-with-lease="$staging_ref:$previous_staging" origin "$staging_commit:$staging_ref"

printf "%s\n" "$staging_commit" > "dist/$tag/staging.txt"
