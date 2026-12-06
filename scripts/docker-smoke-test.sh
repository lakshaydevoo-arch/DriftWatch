#!/usr/bin/env bash
# Starts the full stack with docker-compose.yml, as a separate Compose
# project with its own volumes and a generated password, and checks that it
# works:
#
#   - every service becomes healthy (`docker compose up --wait`);
#   - the services run as non-root users, and only the dashboard publishes
#     a port;
#   - the backend is ready (database connected) and reaches the engine;
#   - the dashboard serves the app, including client-side routes, forwards
#     /api/ to the backend but not /actuator, and sends security headers;
#   - data survives `docker compose down` and a fresh `up`;
#   - the demo seeds its models through the API (computed results, a failed
#     run, dataset drift), and running it again changes nothing.
#
# Usage: scripts/docker-smoke-test.sh [--no-build]
#   --no-build  use images already built (e.g. by `docker compose build`)
#               instead of building them; DRIFTWATCH_IMAGE_TAG picks the tag.
# DRIFTWATCH_SMOKE_PORT sets the host port (default 18090).
# Removes everything it started, volumes included.
set -euo pipefail

cd "$(dirname "$0")/.."

BUILD=--build
[ "${1:-}" = "--no-build" ] && BUILD=--no-build

PROJECT="dw-smoke-$$"
PORT="${DRIFTWATCH_SMOKE_PORT:-18090}"
ENV_FILE="$(mktemp)"
# A throwaway password for a database that lives only as long as this script.
printf 'POSTGRES_PASSWORD=%s\nDRIFTWATCH_PORT=%s\n' "smoke-$$-$RANDOM$RANDOM" "$PORT" > "$ENV_FILE"
if [ -n "${DRIFTWATCH_IMAGE_TAG:-}" ]; then
  printf 'DRIFTWATCH_IMAGE_TAG=%s\n' "$DRIFTWATCH_IMAGE_TAG" >> "$ENV_FILE"
fi

compose() { docker compose --project-name "$PROJECT" --env-file "$ENV_FILE" "$@"; }

cleanup() {
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -f "$ENV_FILE"
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  compose ps >&2 || true
  compose logs --tail 40 >&2 || true
  exit 1
}

ok() { echo "ok: $*"; }

expect() {
  local what="$1" want="$2" got="$3"
  [ "$got" = "$want" ] || fail "$what: expected $want, got $got"
  ok "$what"
}

up() {
  compose up "$BUILD" --detach --wait --wait-timeout 240 >/dev/null 2>&1 ||
    fail "the stack did not become healthy"
}

up
ok "all services healthy"

for service in analytics backend frontend; do
  uid="$(compose exec -T "$service" id -u)"
  [ "$uid" != 0 ] || fail "$service runs as root"
  ok "$service runs as uid $uid"
done

for service in db analytics backend; do
  # `docker port` lists only ports published on the host (`compose port`
  # prints ":0" for an unpublished one).
  if [ -n "$(docker port "$(compose ps -q "$service")")" ]; then
    fail "$service publishes a port on the host"
  fi
done
ok "only the dashboard publishes a port"

expect "backend ready (database connected)" 200 \
  "$(compose exec -T backend curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/actuator/health/readiness)"
expect "backend reaches the engine" 200 \
  "$(compose exec -T backend curl -s -o /dev/null -w '%{http_code}' http://analytics:8000/health)"

WEB="http://127.0.0.1:$PORT"
expect "dashboard index" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$WEB/")"
curl -s "$WEB/models/some-id/runs" | grep -q '<div id="root">' || fail "client-side route did not get index.html"
ok "client-side route gets index.html"
expect "API through the dashboard" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/v1/models")"
curl -s "$WEB/api/v1/models" | grep -q '"totalItems"' || fail "API response is not the backend's"
ok "API response comes from the backend"
if curl -s "$WEB/actuator/health" | grep -q '"status"'; then
  fail "/actuator is forwarded to the backend"
fi
ok "/actuator is not forwarded"
curl -sI "$WEB/" | grep -qi '^content-security-policy:' || fail "no Content-Security-Policy header"
ok "security headers present"

# Persistence: a model created before `down` is still there after `up`.
model_id="$(curl -s -X POST "$WEB/api/v1/models" -H 'Content-Type: application/json' \
  -d '{"name":"smoke-test-model","taskType":"REGRESSION"}' |
  python3 -c 'import json, sys; print(json.load(sys.stdin)["id"])')" ||
  fail "could not create a model"
compose down >/dev/null 2>&1
up
expect "data survives down and up" 200 \
  "$(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/v1/models/$model_id")"

# The demo (driftwatch_analytics.demo), run as the README says.
compose exec -T analytics python -m driftwatch_analytics.demo >/dev/null ||
  fail "the demo failed"
api() { curl -s "$WEB/api/v1/$1"; }
demo_check() {
  python3 -c '
import json, sys
models = {m["name"]: m["id"] for m in json.load(sys.stdin)["items"]}
missing = {"credit-risk", "delivery-time"} - models.keys()
if missing:
    sys.exit(f"missing demo models: {sorted(missing)}")
print(models["credit-risk"])
'
}
credit_id="$(api "models?page=0&size=100" | demo_check)" || fail "demo models not created"
ok "the demo created its models"
api "models/$credit_id/runs?page=0&size=50" | python3 -c '
import json, sys
runs = json.load(sys.stdin)["items"]
statuses = sorted(run["status"] for run in runs)
assert statuses == ["FAILED"] + ["SUCCEEDED"] * 11, statuses
assert any(run["result"] and run["result"]["summary"]["dataset_drift"] for run in runs)
' || fail "credit-risk runs are not what the demo submits"
ok "credit-risk has 12 runs: 1 failed, dataset drift found"
before="$(api "models?page=0&size=100" | python3 -c 'import json, sys; print(json.load(sys.stdin)["totalItems"])')"
compose exec -T analytics python -m driftwatch_analytics.demo >/dev/null || fail "the demo failed on its second run"
after="$(api "models?page=0&size=100" | python3 -c 'import json, sys; print(json.load(sys.stdin)["totalItems"])')"
expect "running the demo again changes nothing ($before models)" "$before" "$after"

echo "All smoke checks passed."
