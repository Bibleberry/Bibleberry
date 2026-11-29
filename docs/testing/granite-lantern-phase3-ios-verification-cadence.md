# Granite Lantern Phase 3: iOS verification scope and cadence

[Granite Lantern #257](https://github.com/Bibleberry/Bibleberry/issues/257), Phase 3. This builds on the accepted ARM runner decision ([#259](https://github.com/Bibleberry/Bibleberry/pull/259)), the harness hardening ([#262](https://github.com/Bibleberry/Bibleberry/pull/262), [#263](https://github.com/Bibleberry/Bibleberry/pull/263)), and the loaded-VM bounds ([#416](https://github.com/Bibleberry/Bibleberry/pull/416), [#418](https://github.com/Bibleberry/Bibleberry/pull/418)). It does not change the Simulator harness, XCUITest, the runner, required checks, or branch protection.

## Problem

Before this change, every push to `main` ran full Simulator runtime acceptance, which takes about 10 to 23 minutes on `macos-26`. Documentation, governance and Linux-only CI merges also ran it, so they could turn `main` red for reasons unrelated to their content. PRs already had `none`, `build` and `runtime` scopes. Main pushes had none.

Of the 19 completed main-push iOS runs from November 27 to 29, 2026, the new classifier would run no macOS job for 12. Two of those 12 failed in the Simulator:

- [46232917655](https://github.com/Bibleberry/Bibleberry/actions/runs/46232917655): Drifting Comet #396, documentation and synthetic assets only.
- [46171891793](https://github.com/Bibleberry/Bibleberry/actions/runs/46171891793): Copper Turnstile canary C #383, a single documentation file.

## Behavior after Phase 3

| Event | Scope source | macOS work |
|---|---|---|
| PR | Unchanged merge-base and integration diffs | `none`: none. `build`: signing-free build. `runtime`: runtime job only. |
| Push to `main` | Diff from `github.event.before` to the pushed commit | Same as PR |
| Force push, new branch, zero or missing `before`, `before` not an ancestor, shallow or mismatched checkout, empty diff, Git error | Fails safe | Full runtime |
| Nightly `schedule` (07:17 UTC) | Always runtime | Full runtime on the current `main` commit |
| `workflow_dispatch` | Always runtime | Full runtime, optional lifecycle probe |
| Scope job failed, cancelled, or produced an unknown scope | Fails safe | Full runtime; the summary records that scope could not be established |

The **iOS verification summary** now reports one of four verification levels:

- **Full runtime acceptance**
- **Build-only verification (no Simulator runtime)**
- **Skipped (no iOS-relevant change)**
- **Failed verification**

It also reports the scope and its reason, the build and runtime proof lines, and, for a main push, the previous main commit the push was compared with. A failed or cancelled macOS job fails the summary even when its proof was not required.

### Classifier additions

These paths were added as unrelated. Each was checked against what the iOS jobs actually read: `npm ci` (no install lifecycle scripts in `package.json`), `tsc -b` (its projects include only `src` and `vite.config.ts`), `vite build`, `npx cap sync ios`, and `scripts/ci/build-ios-simulator.sh`.

- **Governance files:** `.github/copilot-instructions.md`, `.github/pull_request_template.md`, `.github/dependabot.yml`
- **Non-iOS workflows:** `ci.yml`, `collections-browser.yml`, `merge-queue-batch.yml`, `pr-assignment-identity.yml`. `native-android.yml` was already unrelated.
- **Non-iOS scripts:**
  - the `scripts/accountDatabase/`, `accountSupabase/`, `accountVerification/`, `performance/`, `release/`, `releaseAudit/` and `testing/` folders
  - the merge coordinator and CI scope scripts
  - the root performance, smoke and staging scripts
- **Linux-only CI tests:** the ten `tests/ci/*.test.ts` files that do not mention iOS, the Simulator or Xcode

Everything else keeps its previous classification. The iOS workflows, `scripts/ci/ios-scope.mjs`, `build-ios-simulator.sh`, the Simulator scripts and every iOS policy test still require runtime. New workflows, `.github/actions/**`, `.github/CODEOWNERS`, `.nvmrc`, new scripts and new `tests/ci/**` files also default to runtime.

## Redundancy evaluation

**Duplicate macOS build on runtime-scope runs: removed.** Runtime-scope PRs previously ran two macOS jobs. One was the signing-free build. The other was the runtime job, which runs the same five build commands: `select_ios_xcode`, `prepare_ios_project`, `build_unsigned_ios_app`, `verify_ios_bundle` and `run_ios_smoke_unit_tests`. A policy test checks that both jobs run them. The build job now runs only for `build` scope, and runtime scope takes its build proof from the runtime job's unit-test step. Each runtime-scope PR now uses one macOS runner instead of two.

**PR runtime, then main-push runtime for native-sensitive changes: kept.** The PR runs test GitHub's synthetic merge commit. Copper Turnstile lands a separate squash commit, and `main` may have moved in between. Their SHAs differ. Reusing the PR result would require proving that the two commits have equal trees and that the earlier runtime run passed for that tree. That needs Actions API lookups and cross-run provenance checks the workflow does not have today. In the last 120 main commits, native-sensitive changes were 63 of 120. Without proven equality, the main-push run is the only runtime evidence for the accepted commit. Phase 3 keeps it. Tree-equality reuse is a possible later optimization, not part of this change.

**Build-only and skipped pushes, then nightly: by design.** A `none` or `build` main push verifies only its own delta. If an earlier native-sensitive push failed runtime, a later documentation push does not hide that: the earlier run stays red, and the next nightly run tests the current `main` commit in full. A nightly result applies to its exact SHA only.

## Backtest on real `main` history

This replayed the push classifier over the last 120 first-parent `main` commits, November 16 to 29, 2026 (`9bdd785` to `8ffef1d`), with each parent as `before`:

| Window | `none` (no macOS) | `build` | `runtime` | Before Phase 3 |
|---|---:|---:|---:|---|
| Last 20 merges | 12 | 0 | 8 | 20 full runtime runs |
| Last 40 merges | 18 | 0 | 22 | 40 full runtime runs |
| Last 120 merges | 51 | 6 | 63 | 120 full runtime runs |

Runtime reasons across the 120 merges:

- 24 native integration source changes
- 14 web sources that reference native integration
- 25 native, packaging, iOS CI or unclassified inputs

The nightly run adds one full runtime run per day.

## Verification

- **Local results:**
  - `node --experimental-strip-types --test tests/ci/*.test.ts`: 186/186 passed
  - `python3 -m unittest tests/ci/test_ios_simulator_smoke.py`: 35/35 passed
  - ESLint on the changed files and `git diff --check`: clean
- **Classifier tests** in `tests/ci/ios-scope.test.ts` cover:
  - push `none`, `build` and `runtime` paths
  - bridge references in web source
  - multi-commit pushes
  - forced, missing, malformed, zero, equal and non-ancestor `before`
  - checkout mismatch, empty diff, unreadable diff and shallow checkout
  - schedule, dispatch and unrecognized events
  - the new unrelated paths and new-path runtime defaults
- **Mutation check:** removing the forced, ancestry, shallow or empty-diff guard makes these tests fail. The zero-SHA guard is redundant on purpose, because `--is-ancestor` also rejects a missing object.
- **Summary tests** in `tests/ci/native-trigger-parity.test.ts` run the real summary script for 25 combinations. They cover PR, push, schedule and dispatch events, each verification level, failed or cancelled jobs whose proof was not required, and untrustworthy scope results.
- **Hosted evidence** is recorded on the Phase 3 PR and on #257. This PR changes `native-ios.yml`, so its own PR run and its main push are `runtime` scope. Evidence that unrelated main pushes skip macOS, and that the nightly schedule runs, can come only from merges and schedules after this change lands.

## Coordination

- **Copper Turnstile [#202](https://github.com/Bibleberry/Bibleberry/issues/202):**
  - **Already true:** the coordinator counts any failing, cancelled or stale check context on a candidate as blocking, including optional iOS checks (`scripts/ci/merge-queue-batch-lib.ts`). Skipped non-required checks are ignored.
  - **Effect of Phase 3:** governance, documentation and coordinator-only PRs no longer start macOS jobs, so they can no longer be stopped by a Simulator failure. The nightly run wakes the coordinator once a day through its existing `workflow_run` trigger. This is harmless.
  - **Not changed here:** whether an optional iOS runtime failure should stop a batch is a coordinator policy question for #202.
- **CodeCI NoMore [#370](https://github.com/Bibleberry/Bibleberry/issues/370):** `pr-assignment-identity.yml` is now an unrelated path for iOS scope. Its removal or change no longer triggers iOS runtime.
- **Velvet Meteor [#243](https://github.com/Bibleberry/Bibleberry/issues/243):** no change to required checks, rulesets or branch protection. These remain reserved under [AI Development Protocol §1A](../ai-development-protocol.md#1a-owner-authority-and-standing-delegation).

## Residual risks

- The unrelated list is explicit. A future change that makes a listed file an iOS build input would be under-classified until the list is updated. The most plausible case is `npm run build` starting to read a script under `scripts/release/`. The classifier comment names the build inputs that were checked.
- After a red native-sensitive main push, `main` can show later green or skipped iOS runs before the next nightly run. The red run stays visible, and the nightly run re-qualifies the current commit.
- Release qualification is unchanged. Native beta or release scope still needs full runtime evidence on the exact candidate, plus installed or physical-device evidence where required. A nightly or skipped result does not qualify a different SHA.
