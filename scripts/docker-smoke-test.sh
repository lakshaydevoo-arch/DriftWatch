#!/usr/bin/env bash
# Starts the three DriftWatch images with PostgreSQL on a private network
# and checks that they work together:
#
#   - every container reports healthy (its own HEALTHCHECK);
#   - the backend is ready (database connected) and reaches the engine;
#   - the dashboard serves the app, including client-side routes, and
#     forwards /api/ to the backend but not /actuator.
#
# Usage: scripts/docker-smoke-test.sh [tag]   (default tag: dev)
# Expects driftwatch-analytics:<tag>, driftwatch-backend:<tag> and
# driftwatch-frontend:<tag> to exist. Removes everything it starts.
set -euo pipefail

TAG="${1:-dev}"
PREFIX="dw-smoke-$$"
NET="$PREFIX-net"
# Same PostgreSQL as the backend's Testcontainers tests.
POSTGRES_IMAGE="postgres:16.16-alpine"
# A throwaway password for a database that lives only as long as this script.
DB_PASSWORD="smoke-$$-$RANDOM"
WEB_PORT="${DRIFTWATCH_SMOKE_PORT:-18090}"

cleanup() {
  docker rm -f "$PREFIX-web" "$PREFIX-api" "$PREFIX-eng" "$PREFIX-db" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  for c in db eng api web; do
    echo "--- logs: $PREFIX-$c" >&2
    docker logs --tail 40 "$PREFIX-$c" >&2 2>&1 || true
  done
  exit 1
}

wait_healthy() {
  local name="$1" status=""
  for _ in $(seq 1 60); do
    status="$(docker inspect -f '{{.State.Health.Status}}' "$name" 2>/dev/null || echo missing)"
    [ "$status" = healthy ] && { echo "ok: $name is healthy"; return 0; }
    [ "$status" = unhealthy ] && break
    sleep 2
  done
  fail "$name is $status"
}

expect() {
  local what="$1" want="$2" got="$3"
  [ "$got" = "$want" ] || fail "$what: expected $want, got $got"
  echo "ok: $what"
}

docker network create "$NET" >/dev/null

docker run -d --name "$PREFIX-db" --network "$NET" --network-alias db \
  -e POSTGRES_DB=driftwatch -e POSTGRES_USER=driftwatch -e POSTGRES_PASSWORD="$DB_PASSWORD" \
  --health-cmd "pg_isready -U driftwatch -d driftwatch" --health-interval 2s --health-retries 30 \
  "$POSTGRES_IMAGE" >/dev/null
docker run -d --name "$PREFIX-eng" --network "$NET" --network-alias analytics \
  "driftwatch-analytics:$TAG" >/dev/null
wait_healthy "$PREFIX-db"
wait_healthy "$PREFIX-eng"

docker run -d --name "$PREFIX-api" --network "$NET" --network-alias backend \
  -e SPRING_DATASOURCE_URL=jdbc:postgresql://db:5432/driftwatch \
  -e SPRING_DATASOURCE_PASSWORD="$DB_PASSWORD" \
  -e DRIFTWATCH_ANALYTICS_BASE_URL=http://analytics:8000 \
  "driftwatch-backend:$TAG" >/dev/null
wait_healthy "$PREFIX-api"

docker run -d --name "$PREFIX-web" --network "$NET" -p "127.0.0.1:$WEB_PORT:8080" \
  "driftwatch-frontend:$TAG" >/dev/null
wait_healthy "$PREFIX-web"

for c in eng api web; do
  uid="$(docker exec "$PREFIX-$c" id -u)"
  [ "$uid" != 0 ] || fail "$PREFIX-$c runs as root"
  echo "ok: $PREFIX-$c runs as uid $uid"
done

expect "backend ready (database connected)" 200 \
  "$(docker exec "$PREFIX-api" curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/actuator/health/readiness)"
expect "backend reaches the engine" 200 \
  "$(docker exec "$PREFIX-api" curl -s -o /dev/null -w '%{http_code}' http://analytics:8000/health)"

WEB="http://127.0.0.1:$WEB_PORT"
expect "dashboard index" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$WEB/")"
curl -s "$WEB/models/some-id/runs" | grep -q '<div id="root">' || fail "client-side route did not get index.html"
echo "ok: client-side route gets index.html"
expect "API through the dashboard" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$WEB/api/v1/models")"
curl -s "$WEB/api/v1/models" | grep -q '"totalItems"' || fail "API response is not the backend's"
echo "ok: API response comes from the backend"
curl -s "$WEB/actuator/health" | grep -q '"status"' && fail "/actuator is forwarded to the backend"
echo "ok: /actuator is not forwarded"
curl -sI "$WEB/" | grep -qi '^content-security-policy:' || fail "no Content-Security-Policy header"
echo "ok: security headers present"

echo "All smoke checks passed."
