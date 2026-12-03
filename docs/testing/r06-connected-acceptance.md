# R06 connected G09 acceptance — Full M1 evidence matrix (Saffron Pavilion, Issue #328)

**Assignment:** Saffron Pavilion4, [Issue #328](https://github.com/Bibleberry/Bibleberry/issues/328) (WP-09b in the [R06 audit](../project/r06-production-implementation-audit.md)).

## Saffron Pavilion4 qualification — November 30, 2026

The pinned guest-web candidate is accepted `main` `0cfa1e5d6405314b417c91d6d6c1dddd31b8b680`, the merge of Quartz Ridge3. The evidence below concerns that commit. The original evidence record and its HOLD are retained in §§1–8 for traceability. [Dispatch](https://github.com/Bibleberry/Bibleberry/issues/328#issuecomment-7284190520) · [Quartz Ridge3](https://github.com/Bibleberry/Bibleberry/pull/472)

| Hosted evidence | Result |
| --- | --- |
| Canonical guest preflight | Build, manifest verification, dry-run and packaged Worker smoke passed. The manifest SHA-256 was `362437fdfc171f485804ebbacea0fa75b031baaffb9779e3b5ac1a4a7a288d2b`. |
| Canonical artifact | SHA-256 `c929598622bff0632be3be9406c984f8357e33515a8f945a10d7c661fc56b4bf`. The browser step verified the same digest and served its `dist/`. |
| Canonical browser suite | 25 passed on the first attempt, with zero skips or retries. The result validator counted 15 G09 (including a separately built flag-off legacy case), four Notebook and six tablet. |
| Supplemental reader browser acceptance | 83 passed in shard 1 and 75 in shard 2. Shard 1 skipped the six opt-in font profiles. The ordinary shards supply same-commit supporting coverage, including J3 advance previews and J4 G02/G03 cases. |
| Reader and Gateway checks | Hosted lint, reader build and Gateway verification passed. The Gateway job reported 134 passing tests. Reader Core reported 93 reader-shell tests and passing participation, Shelf and reader-profile suites. |

[Hosted CI](https://github.com/Bibleberry/Bibleberry/actions/runs/46450755794) · [Artifact job log](https://github.com/Bibleberry/Bibleberry/actions/runs/46450755794/job/141960318071) · [Hosted browser diagnostics](https://github.com/Bibleberry/Bibleberry/actions/runs/46450755794/artifacts/15393927317) · [Reader shard 1](https://github.com/Bibleberry/Bibleberry/actions/runs/46450755794/job/141960318161) · [Reader shard 2](https://github.com/Bibleberry/Bibleberry/actions/runs/46450755794/job/141960318366) · [Gateway](https://github.com/Bibleberry/Bibleberry/actions/runs/46450755794/job/141960318076) · [Reader Core](https://github.com/Bibleberry/Bibleberry/actions/runs/46450755794/job/141960318356)

### Post-merge font and responsive replay

The local canonical build independently produced artifact SHA-256 `c929598622bff0632be3be9406c984f8357e33515a8f945a10d7c661fc56b4bf`, matching the hosted artifact. The local manifest SHA-256 was `7ad62e75ca570be69b341f006fe9f52c8addc024bfa19789f3a4e6cef75cc29c`. The verifier checked the commit, local manifest digest and artifact file hashes before the strict suite served the bundle.

All **six strict profiles passed** across 320px and 375px at 100% and 200% text. Seven supplemental dev-server responsive cases also passed. The strict checks used Node 24.22.1, Playwright 1.64.1 and system Chromium 156.0.8078.79 on Linux x64, with all six pinned fixture and license file hashes verified. Chromium reported actual rendered glyphs and font weight probes. [Font fixture and replay procedure](../../tests/readerShell/issue-419/README.md)

| Profile at each width | Rendered navigation glyphs | 100% rows / minimum target height | 200% rows / minimum target height |
| --- | --- | --- | --- |
| Intended | Poppins Regular and SemiBold | 4 / 44px | 2 + 2 / 54.39px |
| Blocked webfonts | Liberation Sans Regular and Bold | 4 / 44px | 2 + 2 / 54.39px |
| Size-matched monospace | DejaVu Sans Mono Regular and Bold | 4 / 44px | 2 + 2 / 54.39px |

At both widths the 640px viewport retained 583px of reading height at normal text and 505.22px (78.9%) at 200%, above the 75% threshold. Navigation occupied 57px and 134.78px respectively. The tests verified full single-line labels, fixed navigation while the reader scrolls, visible keyboard focus, correct destinations and Today focus/scroll restoration. The intended-font probes independently verified Lora at weights 400/500/600 and Poppins Regular/Medium/SemiBold at those weights. The local report contains geometry, glyph records and viewport and focus screenshots for all six profiles. [Quartz Ridge3 screenshots and before/after record](https://github.com/Bibleberry/Bibleberry/tree/0cfa1e5d6405314b417c91d6d6c1dddd31b8b680/tests/readerShell/issue-419)

### Connected journey results

| Journey | Candidate evidence |
| --- | --- |
| J1 · First use | Pass. An empty guest profile completes Introduction and Tutorial, enters Today, exits and reloads a Challenge at the saved position, and explicitly finishes once. The Tutorial produces no award. |
| J2 · External Challenge | Pass. Cold web hash and path entry reach the authorized Challenge before onboarding. Exit and Finish return to Today. Unreviewed, embargoed, withdrawn and invalid targets fail closed without rendering the held teaching or granting credit. |
| J3 · Month and preview | Pass. The continuous journey verifies first and later Month entry, Welcome, progress and scroll/focus restoration. The same-commit hosted reader shard exercises pre-release previews at the December/January and February/March boundaries, including the leap-year case. |
| J4 · Continuity and rollover | Pass. The artifact verifies one Continue, restoration and November-to-December gateway-clock rollover without loss of reading, awards or preferences. Same-commit hosted coverage verifies G02 one-time consumption and G03 protected Shelf, retry and corrupt-data handling. |
| J5 · Library, Shelf and Foundations | Pass. The artifact exercises Library, empty Shelf, Foundations' bounded available-content state, retaining a Month and setting Active Focus. Supplemental hosted coverage covers historical catalogue and Shelf cases. The owner-deferred Foundations content remains outside this replay. |
| J6 · Collections, sharing and Saved Scripture | Pass. The artifact verifies one combined Today announcement, earned-only art and Notebook search, gallery/viewer restoration, full-view-only sharing and export/recovery, and R06 Scripture capture with durable independent records and Bible-book browsing. G07 is qualified for the earned-only absence behavior described below. |
| J7 · More, News, appearance and replay | Pass. The artifact verifies guest prompting and dismissal, the device-local disclosure, News and focus restoration, the supported appearance state and Introduction/Tutorial replay without storage changes. Owner-deferred palette and seasonal content remain outside this replay. |
| J8 · Accounts | Outside the guest-only qualification. Hosted sign-in and sync belong to later account acceptance. |

The artifact also passed reload/Back/Forward restoration, truthful completion-write failure and retry, idempotent Finish, no duplicate award, keyboard and reduced-motion checks, 44px controls at 320px and 375px with 200% text, 768/1024 tablet composition, and the separate flag-off production-build regression.

### Original findings on the pinned candidate

| Finding | Disposition |
| --- | --- |
| F1 · Inaccessible completion recovery | Corrected by [#410](https://github.com/Bibleberry/Bibleberry/pull/410). The positive canonical test verifies the heading, focus transfer and 44px controls; the retry case verifies one truthful durable completion. |
| F2 · Stale tutorial mock routes | Corrected in the original assignment. The six guided-tutorial cases passed on the same commit in hosted reader acceptance. |
| F3 · Missing in-shell Card Share | Corrected by [#413](https://github.com/Bibleberry/Bibleberry/pull/413). Canonical export and recovery cases pass, including denial/cancellation, artwork failure and rejection of ineligible export paths. Browser share behavior is exercised through controlled fixtures. |
| F4 · Missing in-shell Scripture capture and book browser | Corrected by [#404](https://github.com/Bibleberry/Bibleberry/pull/404). The canonical capture/browse case and the independent-records case pass. |
| F5 · Navigation reflow with actual and fallback fonts | Corrected by [#472](https://github.com/Bibleberry/Bibleberry/pull/472). Independent Review approved the correction on the PR and it merged into this candidate. The strict opt-in replay supplies the post-merge measurement. |
| F6 · Combined Today announcement timing | Expected behavior, reconfirmed by the continuous canonical test. An award reconciled after the current Today arrival joins the next arrival's combined announcement. |

G07's Foundations & Learning and Special Experiences entries are conditional on an eligible earned Card. The canonical Notebook suite checks that those entries and locked placeholders are absent and rejects unsupported persisted award kinds without requesting their artwork. Positive nonmonthly issuance remains unimplemented under [R06 audit §6.6](../project/r06-production-implementation-audit.md#66-why-g07-collections-can-be-deferred-without-violating-the-spec).

### Technical recommendation

**PASS for the automated Full M1 guest-web qualification** on `0cfa1e5d6405314b417c91d6d6c1dddd31b8b680`. The hosted canonical run and the strict post-merge font replay satisfy the scoped checks. F1 through F5 have passing evidence and F6 matches the accepted behavior. The original technical HOLD is superseded for this candidate. Independent Review owns exact-head disposition of the qualification record. Aaron's hands-on M1a walkthrough and Glass Atlas visual disposition remain owner acceptance items. [Roadmap §6.1](../product/application-development-roadmap.md#61-critical-path-to-a-connected-r06-reader-m1) · [Glass Atlas #265](https://github.com/Bibleberry/Bibleberry/issues/265)

Browser coverage used desktop Chromium emulation, gateway-shaped synthetic responses, offline fonts and controlled browser sharing. Live private staging, hosted accounts and J8, physical devices and native WebViews, OS text scaling, true screen readers and live Google Fonts delivery remain unverified. M2 and release decisions remain separate.

### Local verification commands

The local canonical suite also passed 25/25 on the first attempt with zero skips, and the result validator confirmed the 15/4/6 split. The packaged Worker smoke passed static-header, direct Challenge URL and synthetic 404/503/200 checks. The local Node regression command passed 33 test files, and ESLint passed.

These commands use the pinned checkout, a scratch artifact directory and the verified font files from the fixture procedure above. The local browser runs used `PLAYWRIGHT_BROWSERS_PATH=/workspace/.bibleberry-playwright-system`. A fresh build supplies its own manifest digest.

```sh
sha=0cfa1e5d6405314b417c91d6d6c1dddd31b8b680
manifest=7ad62e75ca570be69b341f006fe9f52c8addc024bfa19789f3a4e6cef75cc29c
node scripts/release/r06-preflight.mjs build "$sha" "$artifact" "$npm_cache"
node scripts/release/r06-preflight.mjs verify "$sha" "$manifest" "$artifact"
node scripts/release/r06-verify-staging.mjs smoke "$sha" "$manifest" "$artifact"
export R06_G09_ARTIFACT_DIR="$artifact/dist"
PLAYWRIGHT_JSON_OUTPUT_FILE="$canonical_report" \
  npx --no-install playwright test --config tests/readerShell/playwright.config.ts \
  '(g09-connected/journeys|notebook-journeys/shell|tablet-composition/shell)\.spec\.ts$' --reporter=list,json
node tests/readerShell/g09-connected/verifyArtifactResults.mjs "$canonical_report"
R06_QUARTZ_FONT_FIXTURE="$fixture" R06_QUARTZ_SOURCE_SHA="$sha" \
  R06_QUARTZ_MANIFEST_SHA256="$manifest" \
  npx --no-install playwright test --config tests/readerShell/playwright.config.ts \
  responsiveAccessibility.spec.ts --reporter=list,html,json
node --experimental-strip-types --test tests/{gateway,participation,shelfPersistence,readerProfile,readerShell}/*.test.ts tests/release/r06-preflight.test.mjs
npx --no-install eslint .
```

## Original qualification evidence

The original Saffron Pavilion implementation used `main` `ebb08449323a5a4e679b069729d075851c998ae6`. Its initial HOLD and proposals are historical. See the current qualification above for the disposition of each finding.

## 1. What this proves and what it does not

Proves, on one commit:

- The merged R06 implementations work **together** in one guest browser profile. That profile starts empty and carries its own state through J1 → J7 and a real November → December rollover. Most other R06 specs seed storage for one journey at a time.
- The journeys pass on a **production build**, not only on the Vite dev server. The new spec builds the R06 bundle with the staging release profile's exact flags (`scripts/release/r06-staging-profile.mjs`), the same fail-closed module substitutions as `scripts/release/r06-client-build.mjs`, and the release module audit. It also builds the ordinary flag-off bundle. Setting `R06_G09_ARTIFACT_DIR` runs the same spec against the `dist/` of a verified `r06-preflight` artifact.
- The release and integrity negatives, persistence, failure recovery, keyboard use, 320/375px, 200% text and reduced motion hold on that production bundle.

Does not prove:

- **Live services.** All gateway responses are **synthetic, gateway-shaped fixtures** served by Playwright route handlers (`tests/readerShell/g09-connected/g09Gateway.ts`, reusing the WP-09a builders validated by `tests/readerShell/m1aGatewayFixtures.test.ts`). None of this is Sanity, Cloudflare Worker, Access or staging evidence. That remains M2 (A2/A3/A8/A10).
- **J8 accounts.** Out of the guest-only scope (#260 A6/A7). Not simulated.
- **Devices and assistive technology.** No physical iOS or Android device, native cold/warm ingress, real screen reader (VoiceOver, TalkBack, NVDA), or tablet 768/1024 composition check was run. Willow Circuit #37 owns performance.
- **Visual acceptance.** Glass Atlas #265 hands-on disposition stays with Aaron.

## 2. How to run

| Purpose | Command |
|---|---|
| All R06 browser acceptance, including the new G09 spec | `npx playwright test --config tests/readerShell/playwright.config.ts` |
| Only the connected G09 spec (builds both bundles in about 10 s) | `npx playwright test --config tests/readerShell/playwright.config.ts g09-connected` |
| The same spec against a verified preflight artifact | `node scripts/release/r06-preflight.mjs build "$SHA" "$OUT"` then `verify`, then `R06_G09_ARTIFACT_DIR="$OUT/dist" npx playwright test --config tests/readerShell/playwright.config.ts g09-connected` |

Hosted CI already runs the first command in **Build reader application → Run R06 reader shell Playwright acceptance suite**. The new spec is registered in `tests/readerShell/playwright.config.ts`, so no workflow, job or check name changed. Running it against the packaged artifact inside **Build and verify R06 release artifact** would need a one-step `ci.yml` change. That is proposed to Dev, not made here (§8).

Clock and data: the device clock is fixed at 2026-11-10 12:00 UTC and the synthetic gateway authorizes 2026-11-15 in `America/New_York`. For the rollover step it moves both to 2026-12-02. Every `https://` request is aborted, and an unmocked `/api/*` request gets a neutral 404.

## 3. G09 journey matrix

**New** = `tests/readerShell/g09-connected/journeys.spec.ts`, on the production bundle. **Existing** = the other R06 specs in `tests/readerShell/`, on the Vite dev server at the same commit. Hosted CI runs both in the same step.

| Journey | New production-bundle coverage | Existing same-commit coverage | Result | Limitations and remaining obligations |
|---|---|---|---|---|
| **J1** First use | Continuous journey, steps "J1 ordinary first launch" and "J1 Today → Challenge": 3-screen Introduction → 4-step Tutorial with focus and `aria-current` → Today; Exit keeps the position, reload restores it, Start from Beginning, explicit Finish completes once; the Tutorial awards nothing | `first-use/shell.spec.ts` (9 cases including save failure and delayed writes); `guided-tutorial/shell.spec.ts` (6); `shell.spec.ts` Today→Finish and 3-screen persistence | **Pass** | None for the guest web scope |
| **J2** External Challenge | "G09 J2 first-use external Challenge…": cold hash link with a forged Month origin opens teaching before Introduction, Tutorial and Month Introduction; Finish goes to Today; reload has no onboarding wall; a cold path link via the SPA fallback works; the next ordinary launch re-offers Introduction → Tutorial; reading data is unchanged | `first-use/shell.spec.ts` J2 warm and cold cases, including warm ingress during an active Introduction and cancelled cold authorization | **Pass** | Native (Capacitor) cold and warm ingress needs device evidence |
| **J3** Month and preview | Continuous journey "J3 first intentional Month entry" and "J3 later Month entry": one-time Introduction and Welcome; current week focused; Finish returns to the same Month, scroll and focus; progress updates silently; a later entry skips the Introduction; `Read Monthly Introduction` replays without a storage change | `shell.spec.ts` "G09 J3 opens 2098-01 / 2098-03 / 2096-03 preview…" uses the real gateway handler and covers the 28th, Feb 27 and leap year, with Welcome and discoveries withheld until month start and `Skip to Welcome`; Month and Introduction retry | **Pass** | The advance-preview cases run on the dev server only |
| **J4** Continuity and rollover | Continuous journey "J5/J4 start an Active Focus Challenge…" covers Today's single `Continue Your Study` resuming the saved screen. "J4 rollover on gateway time" covers G03 admitting November beside the kept Active Focus October with the watermark recorded; reading, awards and preferences are byte-identical; exactly one Continue; December reads and finishes | `shell.spec.ts` J4 G02 (once, consumed on presentation, concurrent tabs, completed-focus precedence, failed admission) and J4 G03 (protected Shelf, replacement, retry, corrupt Shelf) | **Pass** | `Review This Month` and the no-saved-position Month fallback run on the dev server or in `tests/hubContinue` only |
| **J5** Library and Shelf | Continuous journey "J5 Library…": empty Shelf with `Browse All Months` and Foundations; Foundations shows its bounded truthful empty state (one action, no resume); Add to Shelf from the Month → `Kept on Shelf`; Set as Active Focus; reading records unchanged | `month-shelf.spec.ts` (8: shared membership, full-Shelf replacement with Cancel and focus choice, Put Away, stale/unwritable/corrupt Shelf); `historical-catalogue/shell.spec.ts` (4: years, search, cursor retry, focus); `foundations-overview.spec.ts` (4) | **Pass** within owner bounds | Foundations `Resume Reading` and resources are owner-deferred (#22, Nov 27) until Alexis supplies approved content |
| **J6** Collections and Saved Scripture | Continuous journey "J6 one combined Today announcement…" and "J6 Collections…": one combined 2-Card announcement on Today only; View Discoveries; viewer focus restored; acknowledgement saved; Field Notebook "3 Distinct Challenges Completed"; All Earned Cards; only earned art is ever requested. "G09 J6 Saved Scripture stays independent" covers recent-first records, search, and no effect on Cards or reading | `shell.spec.ts` J6 (announcement batching, opt-out, failed ack and write, broken art, large batch at 375/200%, ineligible batch), Collections preview and New markers | **Partial (HOLD)** | **F3:** Share in the full Card view is not mounted. **F4:** there is no Save Scripture capture in R06 and no Bible-book browser. Search Your Cards, year and month galleries, and the Foundations & Learning and Special Experiences entries are tested in `tests/notebook` (isolated), not on the R06 shell |
| **J7** More, News, appearance, replay, invitation | Continuous journey "J7 guest invitation…" and "J7 More…": invitation after 3 distinct Finishes yields to the Card announcement; Account & Progress shows 3 and the device-local disclosure; dismissal is permanent; featured News article and Back with focus; View All News; Appearance shows the `Follow Bibleberry Seasons` default with Choose My Colors truthfully unavailable; Introduction and Tutorial replays return to More with **zero storage change** | `more-news/shell.spec.ts` (6; renamed `settings-news/shell.spec.ts` when Settings replaced More on December 3, [#534](https://github.com/Bibleberry/Bibleberry/issues/534)); `appearance-settings/shell.spec.ts` (4); `shell.spec.ts` J7 invitation (4) | **Pass** within owner bounds | Palette values and the seasonal schedule are owner-deferred (#22, Nov 27; spec §12.2) |
| **J8** Accounts | Not run | `tests/accountSync` etc. (local only) | **Not in scope** | Hosted auth and sync for beta (A6/A7) |

## 4. Cross-cutting matrix (production bundle)

| Requirement | Coverage | Result |
|---|---|---|
| Unauthorized (unreviewed) content | J2 spec: gateway-shaped body with `adaptationReviewed: false` and a sentinel. The sentinel never appears in the DOM or the navigation session; Return to Today; no credit | Pass |
| Embargoed content | J2 spec: future slug → neutral 404 → unavailable. Coming Soon slots expose no Challenge button | Pass |
| Withdrawn content | J2 spec: a Challenge read and completed earlier is withdrawn. The teaching is withheld and the stored completion is kept | Pass |
| Invalid routes | J2 spec: unknown slug with forged origin; `#/month/2026-99` → Page unavailable | Pass |
| Reading-position persistence and restoration | Persistence test: reload, Back/Forward and a second tab restore Screen 2 of 3. Journey: Exit and reload resume; Month scroll and focus restored after Finish | Pass |
| Idempotent Finish and no duplicate Cards | Persistence test: Read Again with a double-click Finish and reload keeps one completion date and one award. Journey: an already-earned discovery is not re-awarded; four completions give two awards | Pass |
| Storage failure, truthful recovery | Persistence test: a failed completion write claims nothing, Retry Finish saves once. Existing dev-server specs cover onboarding, tutorial, Shelf, announcement-ack, invitation and appearance write failures | Pass, but see **F1** |
| Keyboard navigation and focus restoration | Accessibility tests: tabs, reader, Foundations Back, Field Notebook Back and Appearance Back by keyboard, with a visible focus indicator. Journey: viewer Escape, announcement, More replays | Pass |
| 320px and 375px | Accessibility tests: 14 surfaces each have no document or viewport overflow, no clipped controls, and every button at least 44×44 | Pass |
| 200% text | The same audit with `html { font-size: 200% }` | Pass |
| Reduced motion | The same audit under `prefers-reduced-motion: reduce`: no transition or animation longer than 0.01 s on any element | Pass |
| Feature flag off | Legacy test: the ordinary production build opens the legacy `Foundations`/`Archive` shell with no R06 session, Shelf or Month-intro writes and no `/api/months` calls | Pass |
| No silent gateway failure in the ordinary journey | Journey asserts every gateway call returned 200 and there was no page or console error | Pass |

**Mutation check (local, reverted):** making `selectPendingHubAnnouncementAwards` return nothing failed the journey at J1. Disabling `loadTodayShelfRollover` failed it at the rollover step. The assertions discriminate.

## 5. Results recorded during implementation (local container)

Local Chromium is the container's preinstalled build 1243. The pinned Playwright 1.64.1 expects 1248. Hosted CI installs its own browser. Fonts fall back to system fonts in every environment because the webfont request is aborted.

- Baseline at `ebb0844` before any change: R06 suite **100 passed, 1 failed** (see **F5**). Hosted CI run [46174223881](https://github.com/Bibleberry/Bibleberry/actions/runs/46174223881) on `main` `ebb0844` executed the same step and passed.
- New spec: **10 tests** (7 passing checks, plus 3 executable records of findings F1, F3 and F4 declared with `test.fail`, which pass only while the gap still exists). They passed on the in-process release-profile build. The first 7 (all present at checkpoint `f53c84f`) also passed against a locally built and verified `r06-preflight` artifact for that commit (artifact SHA-256 `3ac2dd44…1b00`, manifest `dbb7ca78…c438`). That artifact was built with Node 22 rather than the pinned 24.22.1, so it is an interim local rehearsal, not a qualification artifact.
- Each `test.fail` record was checked with the annotation removed. Each fails at its intended assertion and nowhere earlier.

## 6. Findings (AI Development Protocol §5A)

| ID | Finding | Evidence | Origin | Disposition / next owner |
|---|---|---|---|---|
| **F1** | **Completion-failure recovery is not accessible enough for an essential control.** When the completion write fails, `PersistedChallengeHost` replaces the reader with an unstyled `<p role="status">` and two bare buttons. Focus falls to `<body>`. `Retry Finish` measures 89.5×24 px and `Exit` 25.6×24 px, below the 44 px used everywhere else. There is no heading. The behavior is truthful and retryable, and Tab reaches Retry. | `src/participation/PersistedChallengeHost.tsx` lines 173–184. Reproduce: make the participation `setItem` throw on a completion, then Finish. Executable record: "KNOWN DEFECT F1". | Pre-existing (R06 reader integration, #330); not introduced here | **Dev:** bounded correction (styling, focus to the status or heading, 44 px targets). G09 §10.3 lists "inaccessible essential controls" as a hard blocker, so Review should decide whether this blocks M1 |
| **F2** | **Stale harness.** `guided-tutorial/shell.spec.ts` mocked `/api/months` and `/api/progress/evaluate`, which the gateway does not serve, and called the progress builders with the wrong argument shape. Its tests passed only because none reaches the progress call. | `src/gateway/handler.ts` route table | Harness defect (Radiant Eclipse #372) | **Corrected here** to the real routes; the 6 tests still pass |
| **F3** | **Approved J6 Share is not integrated.** The spec requires a full-view-only Share with export-time attribution. `EarnedCardShareControl` (R14-9) is a standalone component "for future integration" and is mounted nowhere in `src/`. Watermark wording, logo and placement are owner-deferred (§12.2). | `grep EarnedCardShareControl src` finds only its own module. Executable record: "KNOWN GAP F3". | Unimplemented requirement (R06 audit §4 row "Partial / Not verified") | **Planning/Dev:** integration package. **Aaron:** watermark decision or an explicit M1 deferral |
| **F4** | **Save Scripture from anywhere is absent in R06.** `SaveScriptureControl` is mounted only in the legacy `App.tsx`, so an R06 guest cannot create Saved Scripture. The R06 Saved Scripture screen offers recent-first listing and search, but not the Bible-book browser the spec lists. | Executable record: "KNOWN GAP F4". "G09 J6 Saved Scripture stays independent" proves the display path with seeded records. | Unimplemented in R06 | **Planning/Dev:** capture integration and book browser, or Aaron's explicit M1 deferral |
| **F5** | **Font-metric-sensitive assertion (environment observation, not a confirmed defect).** Silent Observatory's "R06 navigation and shared buttons reflow at 320px … 200% text" expects a 2×2 tab grid. With this container's fallback sans font, Collections and More wrap onto separate rows, giving 3 rows of navigation (about 200 of 640 px). The same test passes on the hosted Ubuntu runner. Real devices without the webfont could show the same 3-row layout. | Local failure screenshot; hosted run 46174223881 passed | Undetermined; depends on the font | **Dev/Review:** decide whether to assert font-independent properties, or accept the variation |
| **F6** | **Announcement batching after a Today-origin Finish (observation, by design).** An award reconciled after Finish has already returned to Today joins the combined announcement on the **next** Today arrival, as the R14-6 controller guarantees. The journey checks this explicitly. | `hubCardAnnouncementModel.ts` guarantees | Designed | None unless Review or Aaron want an immediate combined batch |

## 7. M1 recommendation: **HOLD**

The integrated candidate passes every guest-scope G09 journey and cross-cutting check that the current implementation covers, on a production bundle and in one continuous profile. Full M1 still cannot be declared unconditionally:

1. **J6 approved requirements are unimplemented in R06** (F3 Share; F4 Save Scripture capture and Bible-book browser). Each needs implementation or Aaron's explicit deferral out of M1, as was done for Foundations content and palettes.
2. **F1** concerns an essential failure-recovery control that G09 §10.3 treats as a potential hard blocker. Review should disposition it.
3. **Open owner and evidence items:** Glass Atlas #265 visual disposition; Independent Review on the exact PR head; manual screen-reader and physical-device checks (not automatable here); tablet 768/1024.

**Conditions for PASS:** F1 corrected, or accepted by Review and Aaron; F3 and F4 implemented, or explicitly deferred by Aaron; hosted CI green on the exact head, executing (not skipping) the R06 step; Independent Review approval. M2 (live private staging) and J8 remain separate gates. Nothing here supports an M2 or production-readiness claim.

## 8. Proposals for Dev (not made in this assignment)

- In **Build and verify R06 release artifact**, after `verify`, add one step: `R06_G09_ARTIFACT_DIR="$output/dist" npx playwright test --config tests/readerShell/playwright.config.ts g09-connected`. The G09 journeys would then run on the exact CI-built artifact bytes. The step name, job and check names stay unchanged otherwise.
- Disposition F5 so local and hosted results do not diverge on font metrics.
