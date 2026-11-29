# Native Android and iOS CI coverage

Copper Orchard established shared web-bundle coverage for Android and iOS. Pine Relay retains that coverage and routes iOS Simulator runtime acceptance by PR scope. Granite Lantern Phase 3 applies the same scope rules to main pushes and adds a nightly full runtime run on accepted main. [Copper Orchard #242](https://github.com/Bibleberry/Bibleberry/issues/242) · [Pine Relay #284](https://github.com/Bibleberry/Bibleberry/issues/284) · [Granite Lantern #257](https://github.com/Bibleberry/Bibleberry/issues/257) · [Phase 3 report](granite-lantern-phase3-ios-verification-cadence.md)

## Inputs and events

Both native checks build the Vite bundle from `src/**`, `public/**`, `index.html`, root dependency manifests and lockfiles, and Vite, TypeScript, Tailwind, and PostCSS configuration. Capacitor sync packages that bundle and updates each platform's plugin manifests. Android retains its matching PR and main-push path filters, its unfiltered `merge_group` trigger, and its manual dispatch.

PRs and main pushes share three scopes. **none** runs no macOS job. **build** runs only the signing-free build. **runtime** runs the runtime job, which builds the app itself and then runs full Simulator acceptance.

| iOS event or scope | Signing-free iOS Simulator build | iOS Simulator runtime acceptance |
|---|---|---|
| PR or main push with ordinary web source or static assets (`build`) | Runs | Not run / Not required for this change |
| PR or main push with native, shared packaging, iOS workflow or harness, or unclassified changes (`runtime`) | Build proof comes from the runtime job | Runs |
| Mixed web and native PR or main push (`runtime`) | Build proof comes from the runtime job | Runs |
| PR or main push with only recognized unrelated files, such as documentation, governance, Android, or non-iOS CI and tooling (`none`) | Not run / Not required for this change | Not run / Not required for this change |
| Empty, unavailable, or ambiguous PR or push comparison, including a force push or a missing previous main commit | Build proof comes from the runtime job | Runs |
| Scope job fails or reports an unknown scope | Build proof comes from the runtime job | Runs, and the summary records that scope could not be established |
| Nightly schedule (07:17 UTC) on the current `main` commit | Build proof comes from the runtime job | Runs |
| Manual dispatch | Build proof comes from the runtime job | Runs, with the optional `run_lifecycle_probe` defaulting to false |
| `merge_group` | No iOS workflow | No iOS workflow |

Draft and Ready PRs use the same scope rules on open, reopen, and synchronize. Ready promotion alone reuses results for the same head and integration SHA. A new PR run cancels a superseded run for that PR. Each main push, scheduled run and manual dispatch has its own concurrency group.

## Scope

An unfiltered Linux job, **Determine iOS verification scope**, runs for every event and checks out the event commit with full history.

- **Pull requests:** it verifies the synthetic merge commit's parents against the event base and PR head. It compares the unique merge base to the PR head and the event base to the checked-out merge commit.
- **Main pushes:** it requires `forced` to be `false`, the previous main commit (`github.event.before`) to be a real, nonzero ancestor of the pushed commit, and the checkout to match the pushed commit. It classifies every path between those two commits, so each commit in a multi-commit push contributes.
- **Schedule and dispatch:** it selects runtime without a diff. Any other event also selects runtime.

All comparisons use complete, NUL-delimited Git output. A rename is classified as a deletion plus an addition, so both paths contribute. A missing scope result, empty diff, nonregular file change, invalid path, shallow checkout, or Git error requires full runtime acceptance. This also avoids GitHub's workflow path-filter file limit.

Runtime-sensitive inputs include `ios/**`, the app entrypoints, all of `src/readerShell/**`, native and deep-link source, app integration, participation and Preferences persistence, native bridge references in either version of changed web source, native tests and scripts, root packaging inputs, the iOS workflows, and the classifier and its tests. Familiar web sources and static assets can select the build alone.

Recognized unrelated paths are documentation, `android/`, `studio/`, `supabase/` and listed root files. They also include the governance files `.github/copilot-instructions.md`, `.github/pull_request_template.md` and `.github/dependabot.yml`. Finally, they include non-iOS workflows (`ci.yml`, `collections-browser.yml`, `merge-queue-batch.yml`, `pr-assignment-identity.yml`, `native-android.yml`), the release, performance, account and testing scripts, the merge coordinator and CI scope scripts, and Linux-only CI policy tests that do not read any iOS file. None of these is read by `npm ci`, `tsc -b` (which covers `src` and `vite.config.ts`), `vite build`, `cap sync`, or `scripts/ci/build-ios-simulator.sh`.

Unrecognized paths, including new workflows, `.github/actions/**`, new scripts and new `tests/ci/**` files, default to runtime. Add known native integration paths to the detector when moving or adding platform wiring. [Scope detector](../../scripts/ci/ios-scope.mjs) · [Scope tests](../../tests/ci/ios-scope.test.ts) · [Workflow tests](../../tests/ci/native-trigger-parity.test.ts)

## Build and runtime evidence

Both macOS jobs use Xcode 26.4.1 (17E202) and the iOS 26.4 Simulator SDK on `macos-26`. At most one of them runs for a given commit. Their shared commands install dependencies, build Vite, sync Capacitor, check the native App and Preferences packages, compile without signing, verify the bundle ID `com.example.bibleberry.r20poc`, check the packaged HTML and nonempty JS assets, and run the Python smoke unit tests.

The runtime job provisions the iOS 26.4 Simulator runtime if needed and builds its own app at the event SHA. It runs the existing strict Simulator harness against that app. Both macOS jobs build with `build-for-testing`. The runtime harness proves that the single `.xctestrun` targets the same `App.app` before booting, then runs AppUITests with `test-without-building`, so nothing compiles on the booted Simulator. Its `summary.json` classifies any failure as `infrastructure`, `application`, `harness` or `unknown`. [Phase 4 report](granite-lantern-phase4-simulator-acceptance.md) Fresh boot, install, launch and relaunch, Capacitor bridge and Preferences proof, WKWebView and lifecycle assertions, and XCUITest all remain required. The fast job performs no CoreSimulator setup or testing. [iOS workflow](../../.github/workflows/native-ios.yml) · [Runtime harness and historical evidence](r20-4-ios-simulator-runtime.md)

Use the `iOS verification summary` to read the result. Its **Verification** line has one of four values:

- **Full runtime acceptance**
- **Build-only verification (no Simulator runtime)**
- **Skipped (no iOS-relevant change)**
- **Failed verification**

The summary also reports **iOS Build Passed** and **iOS Runtime Verified** separately. It lists the scope and its reason, the PR head and tested integration SHA, or the run SHA on main, schedule and dispatch. On a main push it also lists the previous main commit the push was compared with.

Runtime proof requires both successful smoke execution and a successful runtime job. An expected skip reads **Not run / Not required for this change**. The summary check fails on missing or failed expected proof. It also fails on any failed or cancelled macOS job, even one that was not required, and on an untrustworthy scope result without passing runtime proof.

A build-only or skipped main push verifies only the change that push introduced. It does not re-qualify earlier commits. The nightly run is the full runtime acceptance of the current accepted main commit. Its result applies to that exact SHA only. Runtime and lifecycle artifacts use run-attempt suffixes. The runtime evidence includes `ci-provenance.txt` even on build or smoke failure when the runner can still upload artifacts. A Simulator result does not qualify physical hardware or a signed distribution build.

## Checks & Merge handoff

The live branch protection preflight for #284 returned **Build reader application** and **Verify Sanity Studio**, both GitHub Actions checks. Pine Relay keeps those contexts and the existing **Signing-free iOS Simulator build** name. It adds **iOS Simulator runtime acceptance** and **iOS verification summary** as ordinary workflow checks, together with the scope job, which Granite Lantern Phase 3 renamed **Determine iOS verification scope**. None of the iOS checks was a required check at the last observation: [PR #416](https://github.com/Bibleberry/Bibleberry/pull/416) auto-merged on required checks on November 29, 2026 while its iOS runtime job was still running. Phase 3 changes no required checks or branch protection.

A native-sensitive PR is eligible for Aaron's merge or queue authorization only after Review and Checks & Merge confirm **iOS Runtime Verified** for the exact reviewed head and tested integration SHA. A red, missing, queued, cancelled, or skipped runtime result is a hold. This is an owner-controlled readiness gate. GitHub's current required checks do not automatically block a native-sensitive PR with failed or missing iOS evidence.

If Aaron approves automated enforcement, Checks & Merge should first choose how to enforce the aggregate result on the PR head before queue entry, or design and validate a corresponding queue integration check. Adding the current path-dependent runtime job as a required check would allow irrelevant skip statuses on PRs and leave an absent status on merge-group commits. Adding the summary directly to the current required checks would also leave it absent on merge-group commits. Exercise web-only, native, missing proof, and queue cases before making a protection change. [Merge queue runbook](merge-queue-integration.md)
