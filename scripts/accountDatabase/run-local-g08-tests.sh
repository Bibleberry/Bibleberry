#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT_DIR/scripts/accountDatabase/lib/local-target-guard.sh"
URL="${LOCAL_TEST_DATABASE_URL:?Set LOCAL_TEST_DATABASE_URL to a fresh disposable local database}"
validate_local_database_url "$URL"

run_sql() { psql "$URL" -XAtq -v ON_ERROR_STOP=1 "$@"; }

if [[ "$(run_sql -c "SELECT to_regclass('auth.users') IS NULL
                        AND NOT EXISTS (SELECT FROM pg_namespace WHERE nspname LIKE 'account%')
                        AND NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                        WHERE n.nspname = 'public' AND c.relname LIKE 'account%')")" != t ]]; then
  echo 'G08 requires a fresh disposable database.' >&2
  exit 2
fi

run_sql -f "$ROOT_DIR/tests/accountDatabase/00_local_supabase_auth_bootstrap.sql"
for migration in "$ROOT_DIR"/supabase/migrations/*.sql; do
  run_sql -f "$migration"
done
run_sql -f "$ROOT_DIR/tests/accountDatabase/07_g08_merge_acknowledgements.sql"

account='11111111-1111-4111-8111-111111111111'
rpc() {
  run_sql -c "SET ROLE authenticated" \
    -c "SET request.jwt.claim.sub = '$account'" \
    -c "SET statement_timeout = '10s'" \
    -c "$1"
}

results="$(mktemp -d)"
trap 'rm -rf "$results"' EXIT
workers=()
for i in {1..8}; do
  rpc "BEGIN;
       SELECT public.g08_merge_acknowledgement('$account', 2, true);
       DO \$\$ BEGIN PERFORM pg_sleep(0.25); END \$\$;
       COMMIT" > "$results/$i" &
  workers+=("$!")
done
for worker in "${workers[@]}"; do wait "$worker"; done
if [[ "$(sort "$results"/* | tr -d '\n')" != ffffffft ]]; then
  echo 'Expected exactly one winner across eight independent claim connections.' >&2
  exit 1
fi
if [[ "$(rpc "SELECT public.g08_merge_acknowledgement('$account', 2, false)")" != t ||
      "$(rpc "SELECT public.g08_merge_acknowledgement('$account', 2, true)")" != f ||
      "$(run_sql -c "SELECT count(*) FROM account_feedback_private.merge_acknowledgements")" != 2 ]]; then
  echo 'Expected the winning claim to persist without changing the original claim.' >&2
  exit 1
fi
echo 'G08 passed. Eight independent connections produced one claim winner, and fresh connections preserved the result.'
