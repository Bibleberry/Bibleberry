#!/usr/bin/env bash
set -euo pipefail
set +x

# Run only the River Summit auth proof, on its own disposable loopback stack.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
die() { echo "River Summit local GoTrue: $*" >&2; exit 2; }
[[ ! -s supabase/.temp/project-ref ]] || die 'checkout is linked to a hosted project'
for var in SUPABASE_ACCESS_TOKEN SUPABASE_DB_URL SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID DATABASE_URL; do
  [[ -z "${!var:-}" ]] || die 'unset hosted Supabase and database overrides'
done
for tool in docker node openssl; do
  command -v "$tool" >/dev/null || die "missing prerequisite $tool"
done

name="bibleberry-river-summit-$BASHPID-$RANDOM"
network=
database=
auth=
cleanup() {
  local status=$?
  if [[ -n "$auth" ]] && ! docker rm -fv "$auth" >/dev/null; then status=1; fi
  if [[ -n "$database" ]] && ! docker rm -fv "$database" >/dev/null; then status=1; fi
  if [[ -n "$network" ]] && ! docker network rm "$network" >/dev/null; then status=1; fi
  exit "$status"
}
trap cleanup EXIT

db_image=postgres:17.12-alpine@sha256:f9cf3e1f0066f0eb0c48707d864f0ac5941e9ff454a072077d97a4d278d07d73
auth_image=ghcr.io/supabase/gotrue:v2.198.0@sha256:ba8c0c82c574756c835c696df2a2c698020cc408a42034013d3712e34de7964d
river_bootstrap_password="$(openssl rand -hex 20)"
river_pg_password="$(openssl rand -hex 20)"
river_jwt_secret="$(openssl rand -hex 32)"

network="$(docker network create --label bibleberry.river-summit=local \
  --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$name")"
database="$(POSTGRES_PASSWORD="$river_bootstrap_password" docker run --detach --name "$name-db" \
  --network "$network" --network-alias river-db --env POSTGRES_PASSWORD "$db_image")"

for attempt in {1..45}; do
  if docker exec "$database" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  if [[ "$attempt" == 45 ]]; then die 'disposable Postgres did not become ready'; fi
  sleep 1
done

RIVER_DB_AUTH_PASSWORD="$river_pg_password" docker exec -i --env RIVER_DB_AUTH_PASSWORD "$database" \
  psql -U postgres -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
\getenv river_password RIVER_DB_AUTH_PASSWORD
CREATE ROLE river_auth LOGIN PASSWORD :'river_password';
CREATE DATABASE river_auth OWNER river_auth;
ALTER ROLE river_auth IN DATABASE river_auth SET search_path TO auth, public;
\connect river_auth
CREATE SCHEMA auth AUTHORIZATION river_auth;
SQL

auth="$(GOTRUE_DB_DATABASE_URL="postgres://river_auth:$river_pg_password@river-db:5432/river_auth?sslmode=disable" \
  GOTRUE_JWT_SECRET="$river_jwt_secret" docker run --detach --name "$name-auth" \
  --network "$network" --publish 127.0.0.1::9999 \
  --env GOTRUE_DB_DATABASE_URL --env GOTRUE_JWT_SECRET --env GOTRUE_DB_DRIVER=postgres \
  --env GOTRUE_DB_NAMESPACE=auth --env GOTRUE_API_HOST=0.0.0.0 --env PORT=9999 \
  --env API_EXTERNAL_URL=http://127.0.0.1 --env GOTRUE_SITE_URL=http://127.0.0.1 \
  --env GOTRUE_JWT_EXP=3600 --env GOTRUE_JWT_AUD=authenticated --env GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
  --env GOTRUE_EXTERNAL_EMAIL_ENABLED=true --env GOTRUE_MAILER_AUTOCONFIRM=true \
  --health-cmd 'wget -Y off -q --spider http://127.0.0.1:9999/health' --health-interval 1s \
  "$auth_image")"

for attempt in {1..45}; do
  status="$(docker inspect "$auth" --format '{{.State.Status}}/{{.State.Health.Status}}')"
  if [[ "$status" == running/healthy ]]; then break; fi
  if [[ "$status" == exited/* ]]; then die 'disposable GoTrue exited during startup'; fi
  if [[ "$attempt" == 45 ]]; then die 'disposable GoTrue did not become ready'; fi
  sleep 1
done

published="$(docker port "$auth" 9999/tcp)"
[[ "$published" =~ ^127\.0\.0\.1:[1-9][0-9]{0,4}$ ]] || die 'expected exactly one IPv4 loopback port'
RIVER_SUMMIT_LOCAL_GO_TRUE=1 RIVER_SUMMIT_LOCAL_API_ORIGIN="http://$published" \
  RIVER_SUMMIT_LOCAL_PUBLISHABLE_KEY=sb_publishable_river_summit_synthetic \
  node --experimental-strip-types --test tests/accountAuth/sessionLifecycleCoordinator.local.test.ts
