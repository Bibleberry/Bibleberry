# R13-2B — Fail-closed Supabase email-OTP `AuthProvider`

**Issue:** [#251 — Sable Harbor](https://github.com/Bibleberry/Bibleberry/issues/251) (Phase 05 / R13)
**Builds on:** R13-2A `AuthProvider` + `AccountSessionController` ([#179](https://github.com/Bibleberry/Bibleberry/issues/179)), `SupabasePostgrestTransport` ([#232](https://github.com/Bibleberry/Bibleberry/issues/232)), real-local continuity acceptance ([#246](https://github.com/Bibleberry/Bibleberry/issues/246))
**Scope:** `src/accountAuth/supabaseGoTrueProvider.ts`, one new reason (`unsupportedMethod`) in `src/accountAuth/types.ts`, the barrel export, `tests/accountAuth/supabaseGoTrueProvider.test.ts` and this note. There is no UI, no `src/App.tsx` wiring, no migration, no `supabase/**` config change, no new dependency, no credentials and no hosted project.

## 1. What the adapter does

`SupabaseGoTrueAuthProvider` implements the accepted `AuthProvider` contract against the public GoTrue REST endpoints. It uses an injectable `fetch`, so it adds no SDK. `@supabase/supabase-js` is not a dependency, and none was added.

| `AuthProvider` call | GoTrue request(s) | Notes |
| --- | --- | --- |
| `signIn({ method: 'emailOtp', email })` | `POST /auth/v1/otp` `{ email, create_user }` | Normalizes the email (trim, lowercase), validates it locally, then issues a random 128-bit challenge ID bound to that email |
| `verifyEmailOtp({ challengeId, code })` | `POST /auth/v1/verify` `{ type: 'email', email, token }`, then `GET /auth/v1/user` | The email comes from the bound challenge and is never taken from the caller |
| `restoreSession()` | `GET /auth/v1/user` with the stored token. If the token is rejected or near expiry, it refreshes | Never promotes a stored record without GoTrue confirming it |
| `recoverSession()` | `POST /auth/v1/token?grant_type=refresh_token`, then `GET /auth/v1/user` | Requests refresh. A concurrent rotation of the same installation can satisfy recovery after server re-verification |
| `signOut()` | `POST /auth/v1/logout?scope=local` with the user Bearer token | Conditionally clears the observed installation before attempting remote logout |
| `signIn({ method: 'google' \| 'apple' })` | none | `unauthorized` / `unsupportedMethod`. Nothing pretends to be authenticated |

Every request sends only the publishable key as `apikey`. `Authorization: Bearer` carries only a *user* access token, and only on `/user` and `/logout`. Requests use `redirect: 'error'`, `credentials: 'omit'` and `cache: 'no-store'`, and each has a timeout (default 15 s).

## 2. Security invariants

1. **Server-verified identity only.** A session is promoted only after `GET /auth/v1/user` with the new access token returns a canonical UUID. The adapter never decodes the access token. Tests deliberately mint access tokens whose unverified `sub` names a *different* account and prove the trusted `/user` identity wins. The user ID echoed by the token response is cross-checked, never trusted on its own. Users that are anonymous, not in the `authenticated` aud or role, or malformed are refused.
2. **Challenge binding.** A challenge ID maps to exactly one pending `{ email, expiresAt, attempts }`. Only the most recent challenge is live, and a new `signIn` or `signOut` invalidates earlier ones. Each OTP request takes a monotonic sequence number, separate from the sign-out generation. An older `/otp` response that arrives after a newer request began is discarded as `cancelled` and can never overwrite the newest challenge, whatever order the responses arrive in. Unknown, superseded, expired (client TTL, default 10 min), exhausted (default 5 wrong attempts) and already-consumed challenges return `challengeExpired` without touching the network. Malformed codes count as attempts but are never sent. A concurrent second verify of the same challenge is refused. On OTP verification, the email returned by `/user` must equal the challenge email.
3. **No client secrets (allowlist).** The constructor accepts only two key forms:
   - a `sb_publishable_…` key;
   - a legacy JWT project key with a JSON header and `role` exactly `anon`.

   Everything else is refused, including arbitrary strings, malformed JWTs, missing roles, `authenticated`, `service_role` and `sb_secret_…` keys. It also refuses non-HTTPS non-loopback URLs and URLs that contain credentials or query parameters. This is a format check on the configured key only; the adapter never decodes user tokens for identity.
4. **Injected persistence only.** The store provides a coherent snapshot, atomic `compareAndSet` and shared refresh exclusion. Callers explicitly choose `createInMemoryAuthTokenStore()` for an ephemeral session. See [Frosted Glass](#7-frosted-glass-shared-store-fencing) for the current store contract.
5. **Fail closed.** A rejected refresh token, mismatched verified identity or malformed saved record triggers conditional clearing. Network errors, timeouts, 5xx, rate limits and malformed token responses leave the current pair available for recovery. Storage failures surface a redacted error. An OTP verification that minted a fresh session can revoke its own discarded issuance best-effort. Refresh failure and supersession rely on local discard because rotated bearers can share remote revocation scope.
6. **Refresh-token rotation.** Providers sharing a slot serialize refresh attempts and re-read the store before sending a token. A caller can stop waiting for an exchange already in progress. After a transient `/user` failure, the rotated pair can replace the consumed pair only under the previous account binding and matching revision. Later promotion requires a fresh `/user` check. Conclusive verification failures and failed rotation writes attempt to clear only the affected revision and return without promoting identity.
7. **No silent cross-account switch.** Restore and recover require the GoTrue identity to equal the stored account. The controller's existing `alreadyAuthenticated` guard is unchanged.
8. **Redaction.** Results and log lines are fixed strings. A test asserts that no access token, refresh token, code, email, project key or account ID appears in any non-session result or log line. The only place the token appears is `VerifiedAuthSession.token`, because the transport needs it.
9. **Guest-first.** The provider never touches guest storage. Guest data is cleared only by the accepted coordinator after a durable receipt. Integration tests show that guest data is preserved after a wrong code, unsupported Google sign-in and a revoked restore.

## 3. GoTrue email-OTP configuration at PR #255

`/auth/v1/otp` sends whatever the **Magic Link** template contains. For a user who does not exist yet, the **Confirm signup** template applies when confirmations are enabled. A six-digit code reaches the reader only if the template renders `{{ .Token }}`. Supabase's default hosted Magic Link template renders only a link (`{{ .ConfirmationURL }}`). At #255, `supabase/config.toml` had:

- no `[auth.email.template.*]` overrides, so built-in templates are used. Whether the bundled local template includes `{{ .Token }}` was **not** verified in this session.
- no explicit `otp_length` / `otp_expiry`, so GoTrue defaults apply (6 digits, 3600 s). The adapter's client TTL (10 min) is shorter than the server TTL, which is the safe direction.
- `[local_smtp] enabled = false` and no SMTP, so a local `/otp` call has no mail sink and no way to observe the code. GoTrue may answer 5xx, which this adapter maps to a retryable `networkError` ("Email sign-in is not available right now"), never to success.

The [continuation dispatch](https://github.com/Bibleberry/Bibleberry/issues/251#issuecomment-7265699200) authorizes the local configuration work described in §6. The original proposal was to:

1. set `[auth.email] otp_length = 6` and a deliberate `otp_expiry`, for example 600;
2. add `[auth.email.template.magic_link]` and `[auth.email.template.confirmation]` content files that present `{{ .Token }}` (and optionally drop the link);
3. for local acceptance only, enable the loopback mail-capture service (`[local_smtp]`) so a guarded test can read the code.

A hosted project needs the same template and length settings, plus a real SMTP provider and rate limits. Those are launch decisions and outside this scope.

## 4. Verification executed for PR #255

```sh
node --experimental-strip-types --test tests/accountAuth/*.test.ts      # 75 pass, 0 fail (58 R13-2B + 17 R13-2A)
node --experimental-strip-types --test tests/accountSync/*.test.ts      # 32 pass, 0 fail, 2 skipped (pre-existing opt-in local tests)
npm run lint                                                            # clean
npm run build                                                           # tsc -b + vite build succeed
```

The new test file also type-checks cleanly under `tsc --strict --noEmit` (tests are outside `tsconfig.app.json`).

- **Fake GoTrue coverage:** request shapes and headers; the project-key allowlist; parallel OTP requests completing out of order; transient and conclusive `/user` failures after rotation, plus a sign-out racing them; sign-in for new and existing users; wrong, expired, exhausted, replayed, superseded, malformed and concurrent codes; identity mismatches; anonymous, wrong-role and malformed users; malformed and non-JSON bodies; store save, load and clear failures; network errors, 5xx, 429, timeouts and aborts before and after token issue; restore, refresh, rotation and single-flight; revoked sessions; sign-out revoke and failure; sign-out racing late verify, `/user` and refresh; redaction.
- **Controller and transport coverage:** `AccountSessionController` OTP sign-in → guest sync → sign-out; unsupported Google; revoked restore → `expired`; `SupabasePostgrestTransport` sending the provider's access token as its Bearer credential.

PR #255 verified the adapter with fake GoTrue responses. Its container lacked a running Docker daemon and the Supabase CLI, and the checkout had no mail sink (§3).

## 5. Remaining limitations and future decisions

- **Secure native store:** the Keychain/Keystore `AuthTokenStore` and the web storage policy are future, separately approved work. Until then, a caller must deliberately choose an ephemeral in-memory store.
- **Google and Apple:** OAuth/PKCE, native callbacks, redirect allow-lists, console credentials and entitlements remain unimplemented and need their own approved slice.
- **Proactive refresh:** there is no refresh timer. Callers drive `restoreSession`/`recoverSession`, and `SupabasePostgrestTransport` still expects a current token for each operation.
- **Rate limits:** server-side abuse controls (rate limits, CAPTCHA) are hosted configuration decisions, not client behaviour.
- **`isNewAccount`:** the hint is not populated. Sync mode keeps relying on authoritative remote account state.

## 6. Local email-code acceptance continuation

The disposable Supabase config sets `otp_length = 6` and `otp_expiry = 600`. The local Magic Link and Confirm signup templates render `{{ .Token }}`. The CLI starts Mailpit on the existing runner-owned network and publishes its HTTP inbox on `127.0.0.1:55424`. GoTrue sends to Mailpit over the Docker network, with no host SMTP or POP3 port. Signup confirmations stay disabled for the existing password-grant suites, so the OTP suite exercises the Magic Link template for both new and returning accounts.

Run with Supabase CLI 3.2.0, Docker, `psql`, Node, and the checkout's installed dependencies:

```sh
SB1_RUN_EMAIL_OTP=1 ./scripts/accountSupabase/run-local-supabase-acceptance.sh
```

The runner checks GoTrue's effective SMTP destination, OTP length and expiry and verifies that the inbox URL matches the published loopback endpoint. It retains the existing migration, RLS, password-grant and cross-client suites and their pass gates. The opt-in suite adds about ten minutes for GoTrue's actual expiry window. It submits delivered codes through the accepted provider and controller, reads the transferred progress through the production PostgREST transport, and checks guest retention, rejected codes and session lifecycle. Captured mail and tokens stay out of test output.

Kong reads the static templates from bind mounts. If a restrictive checkout umask gives them mode `0600`, make the two HTML files readable by the Kong container user before starting the stack. GoTrue falls back to its default link email when the template fetch is denied, and the OTP suite detects that fallback.

On a managed Docker host with an injected HTTP proxy, the GoTrue image's BusyBox `wget` health probe can send its container-local request through the proxy. The acceptance run used `wget -Y off` for that exact `127.0.0.1:9999/health` probe and kept Docker's health gate enabled. It also used the runner's `SB1_IMAGE_REGISTRY=ghcr.io` setting and let GoTrue reach Kong's template endpoint on the private Docker network.


## 7. Frosted Glass shared store fencing

[Frosted Glass #467](https://github.com/Bibleberry/Bibleberry/issues/467) adds a provider-neutral ownership contract for a single injected session slot. The token record remains version 1. The store controls the separate opaque revision and installation owner.

| Operation | Contract |
| --- | --- |
| `load` | Reads one coherent snapshot, including the revision of an empty slot. An adapter must prevent callers from modifying a snapshot's backing record. |
| `compareAndSet` | Compares the expected revision and applies the entire update atomically across all clients of that slot. An install assigns a fresh owner. A rotation preserves that owner. Clearing removes the owner and still advances the revision. Revisions can never recur, including after restart, clear or reinstall. |
| Conflict and storage failure | A conflict returns `null` and writes nothing. A rejection also commits nothing. An adapter that might lose the acknowledgement of a successful write must resolve the outcome internally before reporting failure. Reads, writes and refresh-lock failures surface redacted results. |
| `withRefreshLock` | Serializes refresh for all adapters pointing to the slot, from the pre-request re-read through verification and settlement. Ordinary snapshot reads and CAS remain available while a refresh is waiting on GoTrue. |

After supersession, restore or recovery may adopt a newer pair only under the same installation and account binding. The provider checks its own bearer with `GET /auth/v1/user` and re-reads the revision before promotion. Clear, reinstall and account switch end the original operation's authority. Explicit sign-out follows rotations of its observed installation, clears it locally and sends `scope=local` only for the record it removed. If a fresh installation wins the race, sign-out leaves it in place and sends no revocation for it.

GoTrue creates an independent session on a successful email OTP sign-in. The provider relies on that issuance boundary for best-effort cleanup of abandoned OTPs. Rotations can share one GoTrue session, so the provider sends no compensating remote logout for a failed or discarded refresh. It does not decode JWT claims to establish revocation authority. A local owner is only a fencing value. A fresh installation must originate from fresh OTP issuance through the provider. Restart restoration reads the existing installation in place. See [Supabase session behavior](https://supabase.com/docs/guides/auth/sessions) and [local sign-out scope](https://supabase.com/docs/guides/auth/signout).

At accepted base `60c07459078ad9d78e385477fdc3c1a627e9c0a5`, four deferred synthetic checks failed before the source changed. They covered stale refresh success, terminal refresh after replacement, delayed write after logout and sign-in, and delayed terminal cleanup during a fresh sign-in. The focused regression suite also covers delayed commit acknowledgement, same-account reinstall, separate devices, shared-slot winner re-verification, transient rotation holds and a lost response followed by a modeled direct-parent retry. All use deterministic gates or synthetic I/O.

The guarded disposable runner stopped at preflight because Docker was unavailable. The direct-parent/reuse exceptions, actual terminal GoTrue behavior and remote revocation during rotation or across devices remain unverified on the pinned stack for this assignment. The in-memory store proves coordination within a shared JavaScript realm. A future persistent adapter must provide its own cross-context atomicity, refresh exclusion and durable revision lifecycle.
