#!/usr/bin/env bash
# Usage: bash scripts/docker-smoke.sh IMAGE (already loaded in Docker)
set -euo pipefail
umask 077

fail() { echo "docker-smoke: $*" >&2; exit 1; }
[[ $# == 1 && -n ${1:-} && $1 != -* ]] || fail "usage: $0 IMAGE"
image=$1
for tool in docker curl sqlite3; do
  command -v "$tool" >/dev/null || fail "missing $tool"
done
user=$(docker image inspect --format '{{.Config.User}}' "$image")
[[ ! ${user%%:*} =~ ^(root|0*)$ ]] || fail "image must specify a non-root user"

tmp=$(mktemp -d "${TMPDIR:-/tmp}/flagpath-smoke.XXXXXXXXXXXX")
volume=
container=
cleanup() {
  local rc=$?
  if [[ -n $container ]]; then docker rm -f "$container" >/dev/null || rc=1; fi
  if [[ -n $volume ]]; then docker volume rm "$volume" >/dev/null || rc=1; fi
  rm -rf "$tmp" || rc=1
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if docker volume inspect "${tmp##*/}" >/dev/null 2>&1; then fail "volume already exists"; fi
volume=$(docker volume create "${tmp##*/}")

wait_healthy() {
  local status deadline=$((SECONDS + 90))
  while (( SECONDS < deadline )); do
    status=$(docker inspect --format '{{if .State.Running}}{{if .State.Health}}{{.State.Health.Status}}{{else}}missing healthcheck{{end}}{{else}}stopped{{end}}' "$container")
    case "$status" in
      healthy) return ;;
      starting) sleep 1 ;;
      *) fail "container: $status" ;;
    esac
  done
  fail "timed out waiting for Docker healthcheck"
}

check_http() {
  local address base asset response
  address=$(docker port "$container" 8080/tcp)
  [[ $address =~ ^127\.0\.0\.1:[0-9]+$ ]] || fail "expected loopback port"
  base="http://$address"
  local -a get=(curl -q --noproxy '*' -fsS --max-time 10)
  [[ $("${get[@]}" "$base/api/v1/_health") == ok ]] || fail "API health failed"
  response=$("${get[@]}" -o "$tmp/index" -w '%{http_code} %{content_type}' "$base/")
  [[ $response == '200 text/html'* ]] || fail "expected dashboard HTML"
  grep -q 'id="root"' "$tmp/index" || fail "missing dashboard root"
  asset=$(sed -n 's|.*<script [^>]*src="\(/assets/[a-zA-Z0-9_.-]*\.js\)".*|\1|p' "$tmp/index")
  [[ -n $asset ]] || fail "missing dashboard script tag"
  response=$("${get[@]}" -o "$tmp/script" -w '%{http_code} %{content_type}' "$base$asset")
  [[ $response == '200 '*javascript* && -s $tmp/script ]] || fail "missing JavaScript bundle"
}

for run in 1 2; do
  container=$(docker create --pull=never --read-only --tmpfs /tmp \
    --mount "type=volume,source=$volume,target=/data" \
    --publish 127.0.0.1::8080 "$image")
  docker start "$container" >/dev/null
  wait_healthy
  check_http
  [[ $(docker exec "$container" stat -c %a /data/.flagpath-jwt-secret) == 600 ]] || fail "signing key permissions"
  if [[ $run == 1 ]]; then
    [[ $(docker exec "$container" stat -c %a /data/bootstrap-password) == 600 ]] || fail "bootstrap file permissions"
    docker exec "$container" rm /data/bootstrap-password
  else
    docker exec "$container" test ! -e /data/bootstrap-password || fail "password reissued"
  fi
  docker stop -t 15 "$container" >/dev/null
  [[ $(docker inspect --format '{{.State.ExitCode}}' "$container") == 0 ]] || fail "unclean shutdown"

  # Only query the generated ID on a stopped snapshot of this throwaway DB.
  db="$tmp/run-$run.db"
  docker cp "$container:/data/flagpath.db" "$db"
  docker rm "$container" >/dev/null
  container=
  id=$(sqlite3 -init /dev/null -readonly "$db" \
    "SELECT id FROM users WHERE role = 'admin' AND (SELECT count(*) FROM users) = 1;")
  [[ -n $id ]] || fail "expected exactly one bootstrap admin"
  if [[ $run == 1 ]]; then
    initial_id=$id
  else
    [[ $id == "$initial_id" ]] || fail "bootstrap admin changed after recreation"
  fi
done
echo "Flagpath smoke passed: $image (health, dashboard, graceful stop, SQLite persistence)"
