# Silver Trestle · Issue #420

OpenAI Codex implemented this suite in cloud session `6b0c831b-4f38-83ea-8391-257e71dec02e` on `test/issue-420-silver-trestle`. Development Management owns delivery coordination. [Assignment record](https://github.com/Bibleberry/Bibleberry/issues/420#issuecomment-7261684957)

## Artifact and replay

The browser served the untouched `dist/` from the canonical preflight package of accepted `main`, commit `4da07055b47d96c0aca335a3872bd294f7741a86`, tree `0c81ca877310d64f6392204267eca254c50cc25c`. The assignment adds tests and evidence only. The package was built and separately verified locally on Linux x64 with Node 24.22.3, npm 11.19.1, Vite 7.3.7 and Wrangler 4.158.0. The repository pins Node 24.22.1 for hosted CI. Digests identify this local package.

| Digest | SHA-256 |
| --- | --- |
| Manifest | `956e996832cbe8b68bf0253f3325164ab09c5b9baa40831715dc040f706fa0dc` |
| Artifact inventory | `3ac2dd44c3569be775f4a80b7c848cfb86cbfa33080b0094c519790706f21b00` |

Production mode, channel `r06-staging-guest`. The manifest recorded these compile-time values.

```dotenv
VITE_ENABLE_R06_SHELL=true
VITE_ENABLE_RELEASE_GATEWAY_SOURCE=true
VITE_RELEASE_GATEWAY_ORIGIN=
VITE_GATEWAY_ORIGIN=
VITE_ENABLE_DEVELOPER_STUDIO=false
VITE_ENABLE_CHALLENGE_PILOT=false
VITE_ENABLE_PARTICIPATION_PILOT=false
VITE_ENABLE_NATIVE_LIFECYCLE_PROBE=false
```

```bash
sha=4da07055b47d96c0aca335a3872bd294f7741a86
manifest=956e996832cbe8b68bf0253f3325164ab09c5b9baa40831715dc040f706fa0dc
node scripts/release/r06-preflight.mjs build "$sha" /tmp/silver-r06 /tmp/silver-npm
node scripts/release/r06-preflight.mjs verify "$sha" "$manifest" /tmp/silver-r06
npx --no-install playwright test --config tests/readerShell/playwright.config.ts notebook-journeys/shell.spec.ts --list
R06_G09_ARTIFACT_DIR=/tmp/silver-r06/dist npx --no-install playwright test --config tests/readerShell/playwright.config.ts notebook-journeys/shell.spec.ts
R06_G09_ARTIFACT_DIR=/tmp/silver-r06/dist npx --no-install playwright test --config tests/readerShell/playwright.config.ts g09-connected/journeys.spec.ts
```

A rebuild on a different toolchain should use its separately recorded manifest digest. The browser was Playwright-managed Chromium headless 156.0.8078.4. The managed sandbox initially denied a loopback bind. Reruns used the network-enabled execution context and the G09 synthetic routes. Gateway requests were same-origin and image URLs used the validation-required CDN shape with browser-intercepted responses. No request needed a live CMS, staging gateway or image CDN. Wrangler ran its local preflight dry run.

## Executed evidence

| Execution | Result |
| --- | --- |
| Existing Playwright config discovery | 4 dedicated cases. The full discovery listed 115 cases in 11 files. |
| Dedicated suite on the verified package | 4 passed. |
| Dedicated suite with the ordinary G09 in-process release-profile build path | 4 passed. This also checks the normal browser job invocation. |
| Existing G09 connected suite on the same package | 10 reported passed. Seven conventional passes, including the separate flag-off build case, and three existing diagnostic expected failures (F1, F3 and F4). Those diagnostics still reproduced the known gaps. |

The two monthly Cards in the main journey came from real browser **Finish** actions. November was earned first through Today. October was earned later through an authorized historical Challenge deep link. Synthetic gateway progress supplied earned metadata only after the qualifying completion. The dates explicitly distinguish publication order from earning order. Each Card uses its stored image URL. November loads a synthetic illustration and October returns a synthetic 404. These are product earning and display actions using synthetic content.

The dedicated tests cover Collections entry, zero/one/two distinct completions, repeated Finish and reload, four independent search keys, compact rows with thumbnail and reference, year switching and twelve ordered months, month and gallery context, newest-earned-first dates, keyboard/button viewer return and focus, image fallback and transcription, and the exact permitted persistence changes. Entering the Notebook acknowledges award IDs. Opening a Card sets that Card's viewed flag. Hub acknowledgement, dates, completion records, unrelated local keys and session storage are checked for unintended change during the viewer and browse journey.

## G07 deferred-source blocker

Positive Foundations & Learning and event-grouped Special Experiences remain unverified. The accepted model only admits monthly IDs and `thematic | fullMonth` kinds. The real Notebook has no source collection entries. `parseParticipationEnvelope` rejects non-monthly identities before the Notebook can project them. This is the known deferral described in [R14-7 testing notes](../../../docs/testing/r14-7-field-notebook.md) and the [R06 technical audit §6.6](../../../docs/project/r06-production-implementation-audit.md#66-why-g07-collections-can-be-deferred-without-violating-the-spec).

The browser reproduction is the case named **metadata alone cannot turn a persisted record into a non-monthly award**. The input envelope has a valid synthetic monthly control plus two clearly unsupported non-monthly probes. Navigation to the Notebook rewrites the envelope for acknowledgement with only the admitted monthly control. Neither special collection nor its artwork is shown. The probes demonstrate current rejection and empty-entry omission. There is no valid persisted non-monthly fixture format on this candidate. Once Dev supplies an approved durable source/award contract, replay acceptance with seeded eligible teaching Cards and multiple earned event groups plus an unearned event. Genuine non-monthly earning is outside this evidence.

## Final replay

PR #404 and PR #412 remain final replay dependencies. The accepted artifact workflow filters for `g09-connected/journeys.spec.ts`, so its default invocation does not include the new dedicated suite. Use the dedicated selector above against the final verified artifact during the #328 replay. The normal reader browser job discovers both. No workflow change was needed for discovery. This result covers the guest browser paths listed above. Full M1 acceptance and manual device, screen reader, editorial and visual verification remain separate.
