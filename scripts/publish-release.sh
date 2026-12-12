#!/usr/bin/env bash
set -euo pipefail

tag=${1:?Usage: scripts/publish-release.sh TAG path/to/release-notes.md}
notes=${2:?Provide a release notes file}
if [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+-beta\.[1-9][0-9]*$ ]]; then
  release_branch=beta/nsh
  for file in latest.json latest.json.sig interface.nshpkg; do [[ -s "dist/$tag/$file" ]]; done
  size_flags=(--nsh-beta)
else
  [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
  release_branch=main
  size_flags=()
fi
apk="dist/$tag/Anki-Streak.apk"
[[ -s "$apk" && -s "$notes" ]]
bun scripts/check-apk-size.ts "${size_flags[@]}" "$apk"
if [[ "$release_branch" == beta/nsh ]]; then bun scripts/check-ota.ts "dist/$tag"; fi

tag_commit=$(git rev-parse "refs/tags/$tag^{commit}")
git merge-base --is-ancestor "$tag_commit" HEAD
git show HEAD:.github/workflows/publish-release.yml >/dev/null
git push --atomic origin "HEAD:refs/heads/$release_branch" "refs/tags/$tag"

staging_dir=$(mktemp -d)
staging_index="$staging_dir/index"
trap 'rm -f -- "$staging_index"; rmdir -- "$staging_dir"' EXIT
export GIT_INDEX_FILE="$staging_index"
git read-tree HEAD
git update-index --add --cacheinfo 100644,"$(git hash-object -w "$apk")",.release/Anki-Streak.apk
checksum=$(sha256sum "$apk")
checksum_blob=$(printf '%s  Anki-Streak.apk\n' "${checksum%% *}" | git hash-object -w --stdin)
git update-index --add --cacheinfo 100644,"$checksum_blob",.release/SHA256SUMS.txt
git update-index --add --cacheinfo 100644,"$(git hash-object -w "$notes")",.release/release-notes.md
if [[ "$release_branch" == beta/nsh ]]; then
  for file in latest.json latest.json.sig interface.nshpkg; do
    git update-index --add --cacheinfo 100644,"$(git hash-object -w "dist/$tag/$file")",.release/"$file"
  done
fi
staging_commit=$(git commit-tree "$(git write-tree)" -p HEAD -m "Stage signed APK for $tag")
staging_ref="refs/heads/release-assets/$tag"
previous_staging=$(git ls-remote origin "$staging_ref" | cut -f1)
git push --force-with-lease="$staging_ref:$previous_staging" origin "$staging_commit:$staging_ref"
