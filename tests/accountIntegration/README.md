# Timber Union and Atlas Birch local account integration

[Issue #452](https://github.com/Bibleberry/Bibleberry/issues/452) exercises a dedicated R06 browser host with the accepted GoTrue email code provider, session controller, PostgREST transport, reconciliation coordinator and G08 feedback. The host reads the actual R06 guest participation and Shelf stores, including their health and pending-write status. It snapshots committed activity on the first attempt and keeps the same account, fingerprint and idempotency key for retries. It refuses to send a changed guest payload under that attempt. Each host instance can initiate one transfer. Readback mode independently signs in and reads the account envelope through the authorized transport without syncing the second client's guest data.

The transfer mode retains guest participation and Shelf even after a clean commit. The preview continues to render guest data, and the two guest stores do not offer an atomic transition into an authenticated reader. A verified clean transfer can confirm the account commit without claiming that local data was removed. A response-lost retry may recover a durable duplicate receipt while the server only exposes its current envelope. The host requires original committed evidence for G08 and leaves that outcome unverified. Guest Card claims remain subject to the existing server quarantine and trusted verifier. The harness does not issue verified Cards.

[Atlas Birch #493](https://github.com/Bibleberry/Bibleberry/issues/493) connects the same host to the River Summit lifecycle coordinator and the Lunar Meridian G08 RPC. The controller, GoTrue provider and transport share one clock. The browser supplies visibility, page hide/show, connectivity and timer events. Tests can drive those inputs explicitly. Each host starts with an in-memory token slot. Foreground verification or bearer rotation within an installation preserves its transfer outcome. Sign-out or installation replacement ends ownership of the attempt, and disposal cancels host work and clears the local session.

The default G08 backing checks and claims the verified receipt using the current bearer. Each request is tied to its originating installation. A claim can persist before display, so cancellation or losing the response can suppress presentation. A recheck reads the claim without replaying the guest transfer. The Timber Union baseline alone retains the test-only IndexedDB fixture for its existing same-origin and reload checks. Its backing is isolated by browser context and origin.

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

The runner includes the Timber Union baseline followed by the Atlas Birch cases. The Atlas real-stack cases exercise real OTP, foreground verification, proactive refresh, an independent client's authorized readback and duplicate claim, and loss of a successful claim response followed by recheck and same-account sign-in. Their controlled clock reaches the renewal threshold while GoTrue continues to use its own clock. Session expiry, transient connectivity and delayed cancellation are exercised deterministically with wire responses.

When finished, use the pinned CLI from this checkout to stop the runner-owned stack and remove its loopback network, per the accepted runner's cleanup instructions.

```sh
"${SUPABASE_CLI:-supabase}" stop --no-backup
docker network rm bibleberry_sb1_loopback
```

## Browser checks without Supabase

```sh
TIMBER_READER_ONLY=1 npx playwright test --config tests/accountIntegration/playwright.local.config.ts
```

This runs the two reader and IndexedDB baseline cases plus the Atlas wire-response cases. The Atlas cases run the actual reader, GoTrue provider, controller, lifecycle coordinator, PostgREST transport and acknowledgement adapter against an intercepted loopback endpoint. They cover a wrong OTP, original receipt/evidence, a bearer rotation between acknowledgement read and claim, independent clients, lost responses, expiry and reconnect, same-account reinstall, account switch, and disposal during a delayed response. The guarded GoTrue, PostgREST and Mailpit cases are skipped in this mode.
