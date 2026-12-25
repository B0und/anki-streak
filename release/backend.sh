#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
remote=(ssh -o BatchMode=yes -o ClearAllForwardings=yes -o ConnectTimeout=10 netcup_vps)
service=anki-streak-leaderboard
origin=https://192.145.45.73

case "${1:-}" in
  revision)
    image=$("${remote[@]}" "docker inspect -f '{{.State.Status}} {{.Config.Image}}' $service")
    [[ $image =~ ^running\ $service:([a-f0-9]{7,40})$ ]] || { echo "Unexpected container: $image" >&2; exit 1; }
    git rev-parse --verify "${BASH_REMATCH[1]}^{commit}"
    ;;
  health)
    curl --max-time 10 -fsS "$origin/.well-known/oauth-authorization-server" |
      jq -e --arg origin "$origin" '.issuer == $origin' >/dev/null
    [[ $(curl --max-time 10 -sS -o /dev/null -w '%{http_code}' "$origin/v1/transfer/health") == 404 ]]
    ;;
  deploy)
    revision=${3:?Expected source revision}
    [[ $revision =~ ^[0-9a-f]{40}$ && $(git rev-parse HEAD) == "$revision" ]]
    expected=${2:?Expected running revision}
    [[ $expected =~ ^[0-9a-f]{40}$ ]]
    work=$(mktemp -d)
    trap 'rm -rf -- "$work"' EXIT
    git archive "$revision" server src package.json bun.lock release/Dockerfile | tar -xf - -C "$work"
    (cd "$work" && bun build server/main.ts --target=bun --packages=external --outfile=main.js)
    cp "$work/release/Dockerfile" "$work/"
    tar -C "$work" -cf - Dockerfile main.js package.json bun.lock |
      "${remote[@]}" "docker build -t $service:$revision -"
    "${remote[@]}" bash -s -- "$service" "$revision" "$expected" <<'REMOTE'
set -euo pipefail
name=$1
revision=$2
expected=$3
cd "$HOME/anki-streak-leaderboard"
exec 9>deploy.lock
flock -n 9
old=$(docker inspect -f '{{.Config.Image}}' "$name")
[[ $old == "$name:"* && $expected == "${old#*:}"* && -s backend.env ]]
backup=$(mktemp -d "$HOME/anki-backup-XXXXXXXX")
previous="$name-previous-${backup##*-}"
recover() {
  if docker container inspect "$previous" >/dev/null 2>&1; then
    docker rm -f "$name" >/dev/null 2>&1 || true
    docker rename "$previous" "$name"
  fi
  docker start "$name"
}
trap recover EXIT
docker stop "$name"
docker cp "$name:/data/." "$backup/"
docker rename "$name" "$previous"
docker run -d --name "$name" --restart unless-stopped --network radicale_radicale-net \
  --read-only --tmpfs /tmp --env-file backend.env -v "$name-data:/data" "$name:$revision"
for attempt in {1..20}; do
  if docker exec "$name" bun -e '
    const api = await fetch("http://127.0.0.1:3000/.well-known/oauth-authorization-server")
    const transfer = await fetch("http://127.0.0.1:3001/v1/transfer/health")
    if (!api.ok || (await api.json()).issuer !== process.env.LEADERBOARD_URL || transfer.status !== 404) process.exit(1)
  ' && curl -fsS --max-time 5 https://192.145.45.73/.well-known/oauth-authorization-server >/dev/null; then
    trap - EXIT
    docker rm "$previous"
    exit 0
  fi
  sleep 1
done
exit 1
REMOTE
    ;;
  *) exit 2 ;;
esac
