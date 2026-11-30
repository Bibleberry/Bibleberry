# Native Android and iOS CI coverage

North Orchard keeps signing-free iOS compilation on relevant PRs and moves full Simulator runtime qualification to integrated milestone candidates. The nightly accepted-main run remains monitoring; manual dispatch qualifies an explicitly pinned accepted-main SHA. No full runtime job runs for each PR or main push. This is an evidence-sequencing policy only: runtime assertions and release acceptance stay unchanged. [North Orchard #480](https://github.com/Bibleberry/Bibleberry/issues/480) · [Pine Relay #284](https://github.com/Bibleberry/Bibleberry/issues/284) · [Granite Lantern #257](https://github.com/Bibleberry/Bibleberry/issues/257)

## Inputs and events

Both native checks build the Vite bundle from `src/**`, `public/**`, `index.html`, root dependency manifests and lockfiles, and Vite, TypeScript, Tailwind, and PostCSS configuration. Capacitor sync packages that bundle and updates each platform's plugin manifests. Android retains its matching PR and main-push path filters, its unfiltered `merge_group` trigger, and its manual dispatch.

Pull requests use two scopes. **none** runs no macOS job. **build** runs the signing-free compilation. Full **runtime** is reserved for scheduled or manual integrated-candidate qualification and builds the app before running full Simulator acceptance.

| iOS event or scope | Signing-free iOS Simulator build | iOS Simulator runtime acceptance |
|---|---|---|
| PR with ordinary web source, reader UI or static assets, including native references in web modules (`none`) | Not run / Not required for this change | Deferred to integrated milestone |
| PR with native platform/Capacitor adapter, packaging, dependency/build configuration, relevant iOS CI, or unclassified changes (`build`) | Runs | Deferred to integrated milestone |
| Mixed web and native/build PR (`build`) | Runs | Deferred to integrated milestone |
| PR with only recognized unrelated files, such as documentation, governance, Android, or non-iOS CI and tooling (`none`) | Not run / Not required for this change | Not run / Not required for this change |
| Empty, unavailable, or ambiguous PR comparison, or classifier failure | Signing-free build is required; a classifier error is recorded | Deferred to integrated milestone |
| Nightly schedule (07:17 UTC) on the event-bound accepted `main` SHA | Build proof comes from the runtime job | Runs |
| Manual dispatch on `main` with required `accepted_sha` equal to the event SHA | Build proof comes from the runtime job | Runs against that exact SHA |
| Main push | No iOS workflow run | No automatic runtime |
| `merge_group` | No iOS workflow | No iOS workflow |

Draft and Ready PRs use the same scope rules on open, reopen, and synchronize. Ready promotion alone reuses results for the same head and integration SHA. A new PR run cancels a superseded run for that PR. Scheduled and manual runtime runs have distinct concurrency groups and check out the event SHA, never a moving `main` ref.

## Scope

An unfiltered Linux job, **Determine iOS verification scope**, runs for every event and checks out the event commit with full history.

- **Pull requests:** it verifies the synthetic merge commit's parents against the event base and PR head. It compares the unique merge base to the PR head and the event base to the checked-out merge commit.
- **Schedule:** it requires `refs/heads/main` and binds the scope output and checkout to `github.sha` from that scheduled event.
- **Manual dispatch:** it requires `refs/heads/main` and a valid `accepted_sha` exactly matching the event SHA. A moving branch or an unrelated branch run cannot qualify a different commit.
- Main pushes do not trigger this workflow. Unknown events are classified `invalid`; they cannot start a runtime job or create passing integrated qualification. The summary fails closed for unsupported events.

PR comparisons use complete, NUL-delimited Git output. A rename is classified as a deletion plus an addition, so both paths contribute. A missing scope result, empty diff, nonregular file change, invalid path, shallow checkout, or Git error requires a signing-free build, never a skip. This also avoids GitHub's workflow path-filter file limit.

Build-sensitive inputs include `ios/**`, explicit Capacitor/native adapter modules, dependency and packaging inputs, iOS workflows and build scripts, relevant native tests, classifier and iOS policy tests, and unfamiliar paths. Ordinary web UI, reader shell and static asset changes are verified by Linux CI; merely referencing a native adapter or WebView API in web source does not schedule macOS.

Recognized unrelated paths are documentation, `android/`, `studio/`, `supabase/` and listed root files. They also include the governance files `.github/copilot-instructions.md`, `.github/pull_request_template.md` and `.github/dependabot.yml`. Finally, they include non-iOS workflows (`ci.yml`, `collections-browser.yml`, `merge-queue-batch.yml`, `pr-assignment-identity.yml`, `native-android.yml`), the release, performance, account and testing scripts, the merge coordinator and CI scope scripts, and Linux-only CI policy tests that do not read any iOS file. None of these is read by `npm ci`, `tsc -b` (which covers `src` and `vite.config.ts`), `vite build`, `cap sync`, or `scripts/ci/build-ios-simulator.sh`.

Unrecognized paths, including new workflows, `.github/actions/**`, new scripts and new `tests/ci/**` files, default to a signing-free build. Add native adapter paths to the detector when moving or adding platform wiring. [Scope detector](../../scripts/ci/ios-scope.mjs) · [Scope tests](../../tests/ci/ios-scope.test.ts) · [Workflow tests](../../tests/ci/native-trigger-parity.test.ts)

## Build and runtime evidence

Both macOS jobs use Xcode 26.4.1 (17E202) and the iOS 26.4 Simulator SDK on `macos-26`. At most one of them runs for a given commit. Their shared commands install dependencies, build Vite, sync Capacitor, check the native App and Preferences packages, compile without signing, verify the bundle ID `com.example.bibleberry.r20poc`, check the packaged HTML and nonempty JS assets, and run the Python smoke unit tests.

The runtime job provisions the iOS 26.4 Simulator runtime if needed and builds its own app at the event SHA. It runs the existing strict Simulator harness against that app. Both macOS jobs build with `build-for-testing`. The runtime harness proves that the single `.xctestrun` targets the same `App.app` before booting, then runs AppUITests with `test-without-building`, so nothing compiles on the booted Simulator. Its `summary.json` classifies any failure as `infrastructure`, `application`, `harness` or `unknown`. [Phase 4 report](granite-lantern-phase4-simulator-acceptance.md) Fresh boot, install, launch and relaunch, Capacitor bridge and Preferences proof, WKWebView and lifecycle assertions, and XCUITest all remain required. The fast job performs no CoreSimulator setup or testing. [iOS workflow](../../.github/workflows/native-ios.yml) · [Runtime harness and historical evidence](r20-4-ios-simulator-runtime.md)

Use the `iOS verification summary` to read the result. Its **Verification** line has one of four values:

- **Full runtime acceptance**
- **Build-only verification (runtime deferred to integrated milestone)**
- **Skipped (no iOS-relevant change)**
- **Failed verification**

The summary also reports **iOS Build Passed** and **iOS Runtime Verified** separately. It lists the scope and its reason, the PR head and tested integration SHA, or the run SHA on main, schedule and dispatch.

Runtime proof requires both successful smoke execution and a successful runtime job. An expected skip reads **Not run / Not required for this change**. The summary check fails on missing or failed expected proof. It also fails on any failed or cancelled macOS job, even one that was not required, and on an untrustworthy scope result without passing runtime proof.

A PR build-only result is not runtime proof. The nightly run monitors the exact scheduled main SHA; manual dispatch requires an explicit accepted SHA matching its `github.sha`. Runtime and lifecycle artifacts use run-attempt suffixes. The runtime evidence includes `ci-provenance.txt` even on build or smoke failure when the runner can still upload artifacts. A Simulator result does not qualify physical hardware or a signed distribution build.

## Checks & Merge handoff

The coordinator source contains a two-check minimum floor: **Build reader application** and **Verify Sanity Studio**. Independent Review's live main-branch metadata readback reports four currently enforced protected contexts, all bound to GitHub Actions app 15368: those two plus **Build and verify R06 release artifact** and **Reader browser suites (Chromium)**. The older Pine Relay preflight is historical evidence, not the current effective list. This session's branch-protection endpoint returned 403, so it could not independently re-read that live configuration. No branch protection or ruleset setting was altered; existing iOS check/job names remain unchanged.

Ordinary PR merge eligibility does not depend on full iOS runtime. The iOS summary runs for each PR; native, packaging, dependency/build configuration, iOS CI and unclassified diffs require the signing-free iOS build, while a trusted `none` result skips macOS. Any unexpected or missing PR classifier output selects the signing-free fallback and fails the summary. Linux checks remain unchanged for ordinary web diffs. Integrated milestone promotion and native release require passing build and runtime proof for the exact accepted integrated SHA plus applicable physical-device acceptance. Failed, missing, cancelled, or skipped runtime evidence is not a pass and holds promotion/release. A failed integrated run requires evidence-based attribution and protected correction or revert followed by requalification.

If Aaron approves automated enforcement, Checks & Merge should first choose how to enforce the aggregate result on the PR head before queue entry, or design and validate a corresponding queue integration check. Adding the current path-dependent runtime job as a required check would allow irrelevant skip statuses on PRs and leave an absent status on merge-group commits. Adding the summary directly to the current required checks would also leave it absent on merge-group commits. Exercise web-only, native, missing proof, and queue cases before making a protection change. [Merge queue runbook](merge-queue-integration.md)
