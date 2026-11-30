# Local Supabase acknowledgement backing

The standalone adapter implements `MergeAcknowledgements` against a loopback Supabase origin. An opt-in host supplies a publishable or legacy anon key and a getter for its current server-verified session. Pass the adapter to the existing G08 model, which keeps evidence verification, claim-before-display, and cancellation on account changes.

The RPC compares the supplied account with `auth.uid()` and requires a clean reconciliation receipt at the exact committed revision. A historical revision with its own eligible receipt remains valid after the account advances. Partial receipts, revisions with no receipt, and requests for another account fail. The receipt uniqueness constraint makes the existing TX1 account/revision invariant explicit. The claim table holds only the account and revision, and deletion of the receipt cascades to the claim. It adds no independent retention period.

The RPC uses caller privileges. Authenticated callers have SELECT and INSERT on the acknowledgement table, both subject to RLS, and the table's schema is outside the PostgREST exposure list. Acknowledging has no effect on reconciliation or guest clearance. A valid claim still proves only that the acknowledgement was recorded. Losing the response after committing a claim can suppress the announcement on retry.

For local verification, create a fresh disposable UTF-8 PostgreSQL database and run the existing local target guard through the dedicated runner.

```sh
LOCAL_TEST_DATABASE_URL='postgresql:///bibleberry_g08_test?host=/tmp/pg&port=55432' \
  bash scripts/accountDatabase/run-local-g08-tests.sh
node --experimental-strip-types --test tests/accountFeedback/*.test.ts
```

The database suite exercises real TX1 and PostgreSQL policies using simulated PostgREST roles and JWT subjects. The adapter tests use injected HTTP responses. Hosted retention and account-enabled composition remain future work.
