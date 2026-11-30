-- Run against a fresh disposable database through run-local-g08-tests.sh.
\ir _r13_tx1_test_helpers.sql

INSERT INTO auth.users (id) VALUES
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222');

DO $$
DECLARE
  a constant uuid := '11111111-1111-4111-8111-111111111111';
  b constant uuid := '22222222-2222-4222-8222-222222222222';
  r jsonb;
  invalid_revision bigint;
  claim boolean;
  before_ack jsonb;
  before_rows bigint;
BEGIN
  r := pg_temp.call_as(a::text, pg_temp.payload('g08-first', 0, 'newAccountTransfer',
    '{"completedChallenges":{"cms:g08-first":{"completedOn":"2026-11-01"}}}'));
  PERFORM pg_temp.check(r->>'status' = 'committed' AND r->'receipt'->>'durableRevision' = '1', 'TX1 committed revision 1');

  r := pg_temp.call_as(a::text, pg_temp.payload('g08-second', 1, 'existingAccountMerge',
    '{"completedChallenges":{"cms:g08-second":{"completedOn":"2026-11-01"}}}'));
  PERFORM pg_temp.check(r->>'status' = 'committed' AND r->'receipt'->>'durableRevision' = '2', 'TX1 committed revision 2');

  r := pg_temp.call_as(a::text, pg_temp.payload('g08-partial', 2, 'existingAccountMerge',
    '{"earnedAwards":{"card:monthly:2026-10:hope":{"earnedOn":"2026-10-31"}}}'));
  PERFORM pg_temp.check(r->>'outcomeStatus' = 'reconciledWithUnresolved'
    AND r->'receipt'->>'durableRevision' = '3', 'TX1 committed a partial receipt at revision 3');

  r := pg_temp.call_as(b::text, pg_temp.payload('g08-other', 0, 'newAccountTransfer', '{}'));
  PERFORM pg_temp.check(r->>'status' = 'committed', 'Independent account also has revision 1');

  before_ack := pg_temp.get_as(a::text);
  before_rows := pg_temp.row_total(a);
  PERFORM set_config('request.jwt.claim.sub', a::text, true);
  SET LOCAL ROLE authenticated;

  PERFORM pg_temp.check(NOT public.g08_merge_acknowledgement(a, 1, false), 'Unseen historical committed receipt reads false');
  PERFORM pg_temp.check(public.g08_merge_acknowledgement(a, 1, true), 'Exact historical committed receipt can claim');
  PERFORM pg_temp.check(public.g08_merge_acknowledgement(a, 1, false), 'Claim is visible');
  PERFORM pg_temp.check(NOT public.g08_merge_acknowledgement(a, 1, true), 'Duplicate claim loses');
  PERFORM pg_temp.check(NOT public.g08_merge_acknowledgement(a, 2, false), 'Distinct valid revision starts unclaimed');

  FOREACH invalid_revision IN ARRAY ARRAY[0, 3, 4] LOOP
    FOREACH claim IN ARRAY ARRAY[false, true] LOOP
      BEGIN
        PERFORM public.g08_merge_acknowledgement(a, invalid_revision, claim);
        RAISE EXCEPTION 'Invalid, partial or uncommitted revision unexpectedly accepted';
      EXCEPTION WHEN invalid_parameter_value THEN NULL;
      END;
    END LOOP;
  END LOOP;

  FOREACH claim IN ARRAY ARRAY[false, true] LOOP
    BEGIN
      PERFORM public.g08_merge_acknowledgement(b, 1, claim);
      RAISE EXCEPTION 'Foreign receipt unexpectedly accessible';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;

  BEGIN
    INSERT INTO account_feedback_private.merge_acknowledgements VALUES (a, 3);
    RAISE EXCEPTION 'RLS should reject direct insertion for a partial receipt';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM account_feedback_private.merge_acknowledgements WHERE account_id = a;
    RAISE EXCEPTION 'Authenticated callers should lack DELETE';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;

  PERFORM set_config('request.jwt.claim.sub', b::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.check(
    NOT EXISTS (SELECT FROM account_feedback_private.merge_acknowledgements WHERE account_id = a),
    'RLS hides foreign acknowledgement rows');
  PERFORM pg_temp.check(NOT public.g08_merge_acknowledgement(b, 1, false), 'Other account has separate claim state');
  PERFORM pg_temp.check(public.g08_merge_acknowledgement(b, 1, true), 'Other account can claim own receipt');
  RESET ROLE;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.g08_merge_acknowledgement(a, 1, false);
    RAISE EXCEPTION 'Authenticated role without JWT subject unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;

  PERFORM pg_temp.check(NOT has_function_privilege('anon', 'public.g08_merge_acknowledgement(uuid,bigint,boolean)', 'EXECUTE'),
    'Anonymous role cannot execute RPC');
  PERFORM pg_temp.check(NOT has_function_privilege('service_role', 'public.g08_merge_acknowledgement(uuid,bigint,boolean)', 'EXECUTE'),
    'Service role has no RPC grant');
  PERFORM pg_temp.check(pg_temp.get_as(a::text) = before_ack AND pg_temp.row_total(a) = before_rows,
    'Acknowledgement changes no reconciliation snapshot or row totals');

  DELETE FROM auth.users WHERE id = b;
  PERFORM pg_temp.check(
    NOT EXISTS (SELECT FROM account_feedback_private.merge_acknowledgements WHERE account_id = b),
    'Account deletion cascades through the receipt to its acknowledgement');
END;
$$;
