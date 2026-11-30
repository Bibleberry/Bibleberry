-- G08 local account-backed acknowledgement. Each TX1 commit advances the account
-- revision once and records the receipt in the same transaction.
BEGIN;

ALTER TABLE public.account_reconciliation_receipts
  ADD CONSTRAINT account_reconciliation_receipts_account_revision_key
  UNIQUE (account_id, committed_revision);

-- This schema stays outside the PostgREST exposed schemas. The public RPC runs
-- with caller privileges and relies on the existing receipt SELECT policy.
CREATE SCHEMA account_feedback_private;
REVOKE ALL ON SCHEMA account_feedback_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA account_feedback_private TO authenticated;

CREATE TABLE account_feedback_private.merge_acknowledgements (
  account_id uuid NOT NULL,
  committed_revision bigint NOT NULL,
  PRIMARY KEY (account_id, committed_revision),
  FOREIGN KEY (account_id, committed_revision)
    REFERENCES public.account_reconciliation_receipts (account_id, committed_revision)
    ON DELETE CASCADE
);

ALTER TABLE account_feedback_private.merge_acknowledgements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON account_feedback_private.merge_acknowledgements FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON account_feedback_private.merge_acknowledgements TO authenticated;

CREATE POLICY merge_acknowledgements_read_own
  ON account_feedback_private.merge_acknowledgements FOR SELECT TO authenticated
  USING (account_id = (SELECT auth.uid()));

CREATE POLICY merge_acknowledgements_insert_eligible
  ON account_feedback_private.merge_acknowledgements FOR INSERT TO authenticated
  WITH CHECK (
    account_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.account_reconciliation_receipts AS receipt
      WHERE receipt.account_id = merge_acknowledgements.account_id
        AND receipt.committed_revision = merge_acknowledgements.committed_revision
        AND receipt.outcome_status = 'committed'
        AND receipt.unresolved_count = 0
    )
  );

CREATE FUNCTION public.g08_merge_acknowledgement(
  p_account_id uuid,
  p_committed_revision bigint,
  p_claim boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_account_id uuid := auth.uid();
BEGIN
  IF v_account_id IS NULL OR p_account_id IS DISTINCT FROM v_account_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Acknowledgement authorization failed';
  END IF;

  IF p_claim IS NULL OR p_committed_revision IS NULL
     OR p_committed_revision NOT BETWEEN 1 AND 9007199254740991
     OR NOT EXISTS (
       SELECT 1
       FROM public.account_reconciliation_receipts AS receipt
       WHERE receipt.account_id = v_account_id
         AND receipt.committed_revision = p_committed_revision
         AND receipt.outcome_status = 'committed'
         AND receipt.unresolved_count = 0
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Acknowledgement receipt is ineligible';
  END IF;

  IF p_claim THEN
    INSERT INTO account_feedback_private.merge_acknowledgements (account_id, committed_revision)
    VALUES (v_account_id, p_committed_revision)
    ON CONFLICT (account_id, committed_revision) DO NOTHING;
    RETURN FOUND;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM account_feedback_private.merge_acknowledgements AS acknowledgement
    WHERE acknowledgement.account_id = v_account_id
      AND acknowledgement.committed_revision = p_committed_revision
  );
END;
$$;

REVOKE ALL ON FUNCTION public.g08_merge_acknowledgement(uuid, bigint, boolean)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.g08_merge_acknowledgement(uuid, bigint, boolean) TO authenticated;

COMMIT;
