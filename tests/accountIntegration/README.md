# Timber Union local account integration

[Issue #452](https://github.com/Bibleberry/Bibleberry/issues/452) exercises a dedicated R06 browser host with the accepted GoTrue email code provider, session controller, PostgREST transport, reconciliation coordinator and G08 feedback. The host reads the actual R06 guest participation and Shelf stores, including their health and pending-write status. It snapshots committed activity on the first attempt and keeps the same account, fingerprint and idempotency key for retries. It refuses to send a changed guest payload under that attempt. Each host instance can initiate one transfer. Readback mode independently signs in and reads the account envelope through the authorized transport without syncing the second client's guest data.

The transfer mode retains guest participation and Shelf even after a clean commit. The preview continues to render guest data, and the two guest stores do not offer an atomic transition into an authenticated reader. A verified clean transfer can confirm the account commit without claiming that local data was removed. A response-lost retry may recover a durable duplicate receipt while the server only exposes its current envelope. The host requires original committed evidence for G08 and leaves that outcome unverified. Guest Card claims remain subject to the existing server quarantine and trusted verifier. The harness does not issue verified Cards.

The test-only IndexedDB store persists hashed account/revision keys on the dedicated loopback origin. A single read-write transaction checks and adds each claim, so same-origin tabs cannot both win. A separate context, browser profile, or origin has its own backing. A claim can survive reload, and a crash between claim and display can suppress presentation. This is a local test backing. The host's GoTrue session tokens stay in an explicitly in-memory store.

The dedicated Playwright config uses the local suffix because the repository reserves standard `playwright.config.ts` suite configs for hosted workflows.

## Run against disposable Supabase

Run from the repository root with Node, installed project dependencies, Playwright Chromium, Docker, `psql` and Supabase CLI 3.2.0 on PATH (or set `SUPABASE_CLI` to its path).

```sh
npx playwright install chromium
SB1_KEEP_STACK=1 SB1_RUN_EMAIL_OTP=1 bash scripts/accountSupabase/run-local-supabase-acceptance.sh
bash tests/accountIntegration/run-local-browser.sh
```

The first command installs the browser if needed. The accepted stack runner verifies loopback resource ownership, applies the accepted migrations, tests the database and transport, and includes the 600-second OTP expiry check. The browser runner validates the same checkout and network, API and Mailpit port mappings, and the GoTrue SMTP destination. It passes only the loopback origins and publishable key to the browser harness. With a restrictive umask, make the two tracked files under `supabase/templates/` readable by the local Kong container user as described in the [OTP evidence](../../docs/testing/r13-2b-supabase-auth-provider.md#6-local-email-code-acceptance-continuation).

The browser suite uses the accepted R06 shell, the existing synthetic released-gateway fixture and actual loopback GoTrue, Mailpit and PostgREST. It checks real Finish and Save Scripture, failed and successful codes, exact receipt and account readback, duplicate suppression, a discarded commit response, Shelf precedence and Card quarantine. The Shelf conflict fixture selects both months through the actual guest Shelf store. The suite also checks acknowledgement scope across same-origin tabs and reload. Keep Playwright trace, video and screenshots disabled during OTP runs. Test diagnostics contain fixed messages and non-credential assertions.

When finished, use the pinned CLI from this checkout to stop the runner-owned stack and remove its loopback network, per the accepted runner's cleanup instructions.

```sh
"${SUPABASE_CLI:-supabase}" stop --no-backup
docker network rm bibleberry_sb1_loopback
```

## Browser checks without Supabase

```sh
TIMBER_READER_ONLY=1 npx playwright test --config tests/accountIntegration/playwright.local.config.ts
```

This runs the actual R06 guest Finish and Save Scripture persistence test and the same-origin acknowledgement test. It skips the four tests that require Supabase. This mode has no auth fixture and produces no OTP, transport or account readback evidence.

Trusted screen ordering, authenticated reader-state hydration, durable cross-device acknowledgement, refresh and production session storage remain outside the local proof.
