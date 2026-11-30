#!/usr/bin/env bash
set -euo pipefail
set +x

# Consume the disposable stack created by the accepted SB1 runner from this checkout.
# All status values are captured. Only the publishable key reaches the browser tests.
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
root="$PWD"
cli="${SUPABASE_CLI:-supabase}"
network=bibleberry_sb1_loopback
project=bibleberry-sb1-local
die() { echo "Timber Union: $*" >&2; exit 2; }

[[ ! -s supabase/.temp/project-ref ]] || die 'checkout is linked'
for var in SUPABASE_ACCESS_TOKEN SUPABASE_DB_URL SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID DATABASE_URL; do
  [[ -z "${!var:-}" ]] || die 'unset hosted Supabase and database overrides'
done
[[ "$(docker network inspect "$network" --format '{{index .Labels "bibleberry.sb1"}}')" == 'local' ]] ||
  die 'expected the SB1 runner network'
[[ -n "$(docker network inspect "$network" --format '{{index .Labels "bibleberry.sb1.owner"}}')" ]] ||
  die 'expected the SB1 ownership label'
[[ "$(docker network inspect "$network" --format '{{index .Options "com.docker.network.bridge.host_binding_ipv4"}}')" == '127.0.0.1' ]] ||
  die 'expected loopback port bindings'

for service in kong auth rest inbucket db; do
  container="supabase_${service}_${project}"
  [[ "$(docker inspect "$container" --format '{{index .Config.Labels "com.supabase.cli.workdir"}}')" == "$root" ]] ||
    die 'expected a stack owned by this checkout'
  [[ "$(docker inspect "$container" --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}')" == "$network" ]] ||
    die 'a service is outside the runner network'
done

status_env="$("$cli" status -o env 2>/dev/null)" || die 'local Supabase status is unavailable'
get() { sed -nE "s/^$1=\"?([^\"]*)\"?$/\1/p" <<<"$status_env"; }
export TIMBER_API_ORIGIN="$(get API_URL)"
export TIMBER_PUBLISHABLE_KEY="$(get PUBLISHABLE_KEY)"
export TIMBER_MAIL_ORIGIN="$(get MAILPIT_URL)"
unset status_env
[[ "$TIMBER_API_ORIGIN" =~ ^http://127\.0\.0\.1:[0-9]+$ &&
   "$TIMBER_MAIL_ORIGIN" =~ ^http://127\.0\.0\.1:[0-9]+$ &&
   "$TIMBER_PUBLISHABLE_KEY" =~ ^sb_publishable_[A-Za-z0-9_-]{8,}$ ]] ||
  die 'expected loopback API and inbox endpoints and a publishable key'
[[ "$(docker port "supabase_kong_${project}" 8000/tcp)" == "${TIMBER_API_ORIGIN#http://}" &&
   "$(docker port "supabase_inbucket_${project}" 8025/tcp)" == "${TIMBER_MAIL_ORIGIN#http://}" ]] ||
  die 'API or inbox does not match the disposable stack'
smtp="$(docker inspect "supabase_auth_${project}" --format   '{{range .Config.Env}}{{if eq (index (split . "=") 0) "GOTRUE_SMTP_HOST"}}{{println .}}{{end}}{{end}}')"
[[ "$smtp" == "GOTRUE_SMTP_HOST=supabase_inbucket_${project}" ]] ||
  die 'GoTrue SMTP does not target the disposable inbox'

unset TIMBER_READER_ONLY
export PLAYWRIGHT_NO_COPY_PROMPT=1
exec ./node_modules/.bin/playwright test --config tests/accountIntegration/playwright.local.config.ts
