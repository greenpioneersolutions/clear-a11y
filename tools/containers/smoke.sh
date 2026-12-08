#!/usr/bin/env bash
# Smoke test for the Clear A11Y container images, run the same way under Docker and Podman.
# ADR 0029 says both runtimes are supported; this script is how CI (.github/workflows/containers.yml)
# proves it, and a contributor can run exactly what CI runs:
#
#   pnpm nx run cli:docker-build      # or cli:podman-build
#   tools/containers/smoke.sh docker cli
#
#   pnpm nx run server:podman-build   # or server:docker-build
#   tools/containers/smoke.sh podman server
#
# It expects the image clear-a11y/<app>:local (what the *-build targets tag) and needs curl and jq.
# It serves a one-page fixture from a second container on a private network, so no internet access
# is needed after the images are built, and every container it starts is removed on exit.
#
# Every `run` below uses the same flags as docs/containers.md. If you change a command there,
# change it here too (and the other way round), so CI tests what the docs tell people to type.

set -euo pipefail

RUNTIME="${1:-}"
APP="${2:-}"
case "$RUNTIME" in docker | podman) ;; *) echo "usage: $0 <docker|podman> <cli|server>" >&2; exit 2 ;; esac
case "$APP" in cli | server) ;; *) echo "usage: $0 <docker|podman> <cli|server>" >&2; exit 2 ;; esac

IMAGE="clear-a11y/${APP}:local"
RUN_ID="ca11y-smoke-$$"
NETWORK="$RUN_ID"
FIXTURE="${RUN_ID}-fixture"
WORKDIR="$(mktemp -d)"
CONTAINERS=()

rt() { "$RUNTIME" "$@"; }
log() { printf '\n==> %s\n' "$*"; }
fail() {
  printf '\nFAIL: %s\n' "$*" >&2
  exit 1
}

cleanup() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    for c in "${CONTAINERS[@]}"; do
      printf '\n--- logs: %s\n' "$c" >&2
      rt logs "$c" >&2 2>&1 || true
    done
  fi
  for c in "${CONTAINERS[@]}"; do rt rm -f "$c" >/dev/null 2>&1 || true; done
  rt network rm "$NETWORK" >/dev/null 2>&1 || true
  rt volume rm "${RUN_ID}-data" >/dev/null 2>&1 || true
  # Files written through the bind mount belong to the host user, so this needs no sudo.
  rm -rf "$WORKDIR"
  exit "$status"
}
trap cleanup EXIT

# Wait until a command succeeds, or fail after $1 seconds.
wait_for() {
  local seconds=$1 what=$2
  shift 2
  local i
  for ((i = 0; i < seconds; i++)); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  fail "timed out after ${seconds}s waiting for: $what"
}

# A free TCP port on the host's loopback interface.
free_port() { node -e "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }

rt image inspect "$IMAGE" >/dev/null 2>&1 ||
  fail "image $IMAGE not found. Build it first: pnpm nx run ${APP}:${RUNTIME}-build"

log "$RUNTIME $(rt --version | head -1)"

# ---- a fixture page with one seeded barrier (an image with no text alternative) ----
log "Starting the fixture page on a private network"
rt network create "$NETWORK" >/dev/null
CONTAINERS+=("$FIXTURE")
rt run -d --name "$FIXTURE" --network "$NETWORK" --entrypoint node "$IMAGE" -e "
  require('http').createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html lang=\"en\"><head><title>Smoke</title></head><body><main><h1>Smoke</h1><img src=\"data:image/gif;base64,R0lGODlhAQABAAAAACw=\" width=\"40\" height=\"40\"></main></body></html>');
  }).listen(8080, '0.0.0.0');
" >/dev/null
FIXTURE_URL="http://${FIXTURE}:8080/"

has_image_alt() { jq -e '[.. | objects | select(has("ruleId")) | .ruleId] | any(test("image-alt"))' "$1" >/dev/null; }

smoke_server() {
  local name="${RUN_ID}-server" port token
  port="$(free_port)"
  token="smoke-$(node -e "console.log(require('crypto').randomBytes(16).toString('hex'))")"

  log "The image keeps its HEALTHCHECK (Podman drops it unless built with --format docker)"
  local hc
  hc="$(rt image inspect --format '{{json .Config.Healthcheck}}' "$IMAGE")"
  [ -n "$hc" ] && [ "$hc" != "null" ] && [ "$hc" != "{}" ] || fail "image has no health check: $hc"
  echo "$hc"

  log "Starting the server (docs/containers.md: run the server)"
  CONTAINERS+=("$name")
  rt run -d --name "$name" --network "$NETWORK" -p "127.0.0.1:${port}:3000" \
    -e CLEAR_A11Y_TOKEN="$token" \
    -e ALLOWED_TARGETS="http://${FIXTURE}:8080" \
    -v "${RUN_ID}-data:/data" \
    "$IMAGE" >/dev/null

  local base="http://127.0.0.1:${port}"
  wait_for 120 "GET /health" curl -fsS "$base/health"
  curl -fsS "$base/health"
  echo

  log "The container health check reports healthy"
  if [ "$RUNTIME" = podman ]; then
    # Podman runs health checks from systemd timers, which a CI runner may not have; run it directly.
    wait_for 60 "podman healthcheck run" podman healthcheck run "$name"
  else
    wait_for 90 "health status healthy" sh -c "[ \"\$(docker inspect --format '{{.State.Health.Status}}' $name)\" = healthy ]"
  fi

  log "Requests without the token are refused"
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$base/scans" -H 'Content-Type: application/json' -d '{"targets":["'"$FIXTURE_URL"'"]}')"
  [ "$code" = 401 ] || fail "expected 401 without a token, got $code"

  log "A scan runs Chromium inside the container and finds the seeded barrier"
  local id
  id="$(curl -fsS -X POST "$base/scans" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
    -d '{"targets":["'"$FIXTURE_URL"'"],"label":"smoke"}' | jq -r .id)"
  [ -n "$id" ] && [ "$id" != null ] || fail "scan was not accepted"
  local status=""
  for _ in $(seq 1 180); do
    status="$(curl -fsS -H "Authorization: Bearer $token" "$base/scans/$id" | jq -r .status)"
    case "$status" in succeeded | failed | cancelled) break ;; esac
    sleep 1
  done
  [ "$status" = succeeded ] || fail "scan ended with status '$status'"
  curl -fsS -H "Authorization: Bearer $token" "$base/scans/$id/findings" >"$WORKDIR/findings.json"
  has_image_alt "$WORKDIR/findings.json" || fail "the scan did not report the missing alt text"
  echo "found the missing alt text"
}

smoke_cli() {
  log "A one-off scan runs Chromium inside the container and finds the seeded barrier"
  local name="${RUN_ID}-scan"
  CONTAINERS+=("$name")
  # Exit code 1 means "found a violation" (the default --fail-on), which the fixture is built to do;
  # 2 or anything else is a crash or usage error.
  local code=0
  rt run --name "$name" --network "$NETWORK" "$IMAGE" \
    scan "$FIXTURE_URL" --engines static --no-screenshots --out /tmp/clear-a11y --json >"$WORKDIR/report.json" || code=$?
  [ "$code" = 0 ] || [ "$code" = 1 ] || fail "scan exited with code $code"
  has_image_alt "$WORKDIR/report.json" || fail "the scan did not report the missing alt text"
  echo "found the missing alt text"

  log "connect with a named volume (docs/containers.md: the bridge, option 1)"
  local bridge="${RUN_ID}-bridge" port
  port="$(free_port)"
  CONTAINERS+=("$bridge")
  rt run -d --name "$bridge" -p "127.0.0.1:${port}:7341" -v "${RUN_ID}-data:/data" "$IMAGE" >/dev/null
  wait_for 60 "the bridge's listening line" sh -c "$RUNTIME logs $bridge 2>&1 | grep -q 'engine listening'"
  # The bridge answers plain HTTP with 404; any answer proves the 127.0.0.1 port mapping works.
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${port}/")"
  [ "$code" = 404 ] || fail "expected 404 from the bridge through the port mapping, got $code"
  rt exec "$bridge" sh -c 'touch /data/extension-write-test' || fail "pwuser cannot write to the named volume"
  echo "bridge reachable on 127.0.0.1:${port}; named volume writable"

  log "A bind mount owned by you is writable (docs/containers.md: the bridge, option 2)"
  local mount="$WORKDIR/.clear-a11y"
  mkdir -p "$mount"
  local -a as_you
  if [ "$RUNTIME" = podman ]; then
    as_you=(--userns=keep-id --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$mount:/data:Z")
  else
    as_you=(--user "$(id -u):$(id -g)" -e HOME=/tmp -v "$mount:/data")
  fi
  rt run --rm "${as_you[@]}" --entrypoint sh "$IMAGE" -c 'touch /data/bind-write-test'
  [ -f "$mount/bind-write-test" ] || fail "the file written in the container is missing on the host"
  local owner
  owner="$(node -e 'console.log(require("fs").statSync(process.argv[1]).uid)' "$mount/bind-write-test")"
  [ "$owner" = "$(id -u)" ] || fail "file is owned by uid $owner on the host, not by you ($(id -u))"
  echo "bind mount writable; the file belongs to uid $owner"
}

"smoke_$APP"
log "PASS: $APP image under $RUNTIME"
