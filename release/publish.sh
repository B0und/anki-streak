#!/usr/bin/env bash
# Publish only an already tagged, merged version. The GitHub workflow verifies the APK again.
set -euo pipefail
cd "$(dirname "$0")/.."
tag=${1:?Usage: release/publish.sh vX.Y.Z RELEASE_NOTES}
notes=${2:?Provide a release notes file}
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ && -s $notes ]]
[[ -z $(git status --porcelain) && $(git branch --show-current) == main ]]
commit=$(git rev-parse "refs/tags/$tag^{commit}")
[[ $commit == "$(git rev-parse HEAD)" && $commit == "$(git ls-remote origin refs/heads/main | cut -f1)" ]]
running=$(bash release/backend.sh revision)
git diff --exit-code "$running" "$commit" -- server/{transport,native,agentOAuth}.ts blood/{core,pipe,server} workspace.blood package.lock package.json bun.lock release/Dockerfile
bash release/backend.sh health

export RELEASE_VERSION=${tag#v}
blood check --frozen
blood lint --frozen
blood test blood/shared blood/verification tools/widget --frozen
blood/android/build.sh --release --lint
apk=target/blood/android/Anki-Streak.apk
[[ $(git rev-parse HEAD) == "$commit" && -z $(git status --porcelain) ]]

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export GIT_INDEX_FILE="$work/index"
git read-tree "$commit"
stage() {
  git update-index --add --cacheinfo 100644,"$(git hash-object -w --stdin)",.release/"$1"
}
stage Anki-Streak.apk < "$apk"
(cd "$(dirname "$apk")" && sha256sum Anki-Streak.apk) | stage SHA256SUMS.txt
stage release-notes.md < "$notes"
staging=$(git commit-tree "$(git write-tree)" -p "$commit" -m "Stage signed APK for $tag")
ref="refs/heads/release-assets/$tag"
previous=$(git ls-remote origin "$ref" | cut -f1)
git push --atomic --force-with-lease="$ref:$previous" origin "refs/tags/$tag" "$staging:$ref"
