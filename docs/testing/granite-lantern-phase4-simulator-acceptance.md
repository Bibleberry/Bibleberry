# Granite Lantern Phase 4: simulator acceptance architecture

[Granite Lantern #257](https://github.com/Bibleberry/Bibleberry/issues/257), Phase 4. It builds on the ARM runner decision ([#259](https://github.com/Bibleberry/Bibleberry/pull/259)), the harness hardening ([#262](https://github.com/Bibleberry/Bibleberry/pull/262), [#263](https://github.com/Bibleberry/Bibleberry/pull/263)), the loaded-VM bounds ([#416](https://github.com/Bibleberry/Bibleberry/pull/416), [#418](https://github.com/Bibleberry/Bibleberry/pull/418)), the screenshot-timeout tolerance ([#426](https://github.com/Bibleberry/Bibleberry/pull/426)) and the Phase 3 cadence ([#423](https://github.com/Bibleberry/Bibleberry/pull/423)).

## What the baseline did

The runtime job ran these stages in order:

1. Built the app with `xcodebuild build` for `generic/platform=iOS Simulator`. With no active architecture, this compiles a universal `arm64 x86_64` `App.app`.
2. Booted one simulator and ran the simctl phase on that `App.app`: install, launch, PID identity, terminate, a fresh relaunch, a PTY Preferences bridge check and crash checks.
3. Ran `xcodebuild test -project … -scheme App -destination id=<udid>` on the same simulator. The scheme's Debug configuration sets `ONLY_ACTIVE_ARCH = YES`. The test destination therefore resolved to arm64 only, and Xcode rebuilt App and AppUITests inside the test step, while the simulator was booted on a loaded VM.

Step 3 had two consequences:

- **Wasted load:** CPU-heavy compilation ran during the most fragile stage.
- **Weaker provenance:** XCUITest installed and drove an arm64-only App rebuilt in step 3, not the universal binary the simctl phase had verified.

The simulator was already a single controlled session: lifecycle checks and XCUITest used the same booted device, and the scheme sets `parallelizable = "NO"`, so nothing was cloned. Consolidating the session further would not remove anything.

## Change

- **Build once.** `build_unsigned_ios_app` runs `xcodebuild build-for-testing` for the generic simulator destination before any simulator boots. It produces `App.app`, `AppUITests-Runner.app` and exactly one `.xctestrun`. `verify_ios_bundle` requires all three. The build-only job and the lifecycle probe use the same helper.
- **Prove the target before booting.** Before creating a simulator, `scripts/ios-simulator-smoke.py` requires exactly one `.xctestrun` in `DerivedData/Build/Products`. Every `UITargetAppPath` in it must resolve, through `__TESTROOT__`, to the `--app-path` that the simctl phase installs. The harness records the `.xctestrun` path, the resolved app and the App executable's SHA-256 in `summary.json`. A missing, extra, unreadable or mismatched product fails as `harness` before any simulator work.
- **Run without building.** AppUITests run with `xcodebuild test-without-building -xctestrun <the verified file> -destination id=<udid> -resultBundlePath …`. First, the harness re-hashes the App executable and fails as `harness` if it changed after the simctl phase. Nothing compiles while the simulator is booted.
- **Classify failures.** `summary.json` now records `failureClass`, chosen only from positive evidence:

  | Class | Evidence |
  |---|---|
  | `infrastructure` | CoreSimulator or simctl transport failure, with no new crash report |
  | `application` | A new crash report (always wins), a Capacitor `.then()` Proxy trap, or an XCUITest failure where every extracted failure is an XCTest assertion (`XCTAssert… failed`, `XCTUnwrap failed`) |
  | `harness` | Missing or mismatched build-for-testing products |
  | `unknown` | Anything else: XCUITest exit 65 with no failure text, non-assertion text such as a screenshot timeout, a lost test runner or a launch failure, or assertions mixed with such text |

  Classification is separate from diagnostics. All extracted failure text still appears in the error, the `::error` annotations and `summary.json` `xcuitestFailures`. `xcuitestFailureEvidence` records whether that text was `assertion`, `mixed`, `non-assertion` or `none`. Classification never adds retries or changes pass or fail. An infrastructure retry entry keeps the first attempt's class, error and evidence directory. The `::error` annotation names the class.

These are unchanged:

- simctl install, launch, PID and binary identity, terminate postconditions, fresh relaunch PID
- fresh PTY PID proof and the native `Preferences.get` bridge check
- screenshots, crash detection and every AppUITests assertion
- the device-reset budget, timeouts and the runner

## Controlled hosted comparison

Each sample was one `workflow_dispatch` full runtime run on `macos-26` ARM. All six were dispatched at once so the two variants met the same runner load. They used the same app, web and native source: the Phase 4 branch differed from the baseline only in the harness, CI helper, tests and the diagnostic comparison workflow.

- **Baseline:** `main` at `8ffef1d`.
- **Proposed:** the Phase 4 branch at `30ad777`.

| Run | Variant | Result | Job | Build step | Smoke step | Boot to ready | simctl phase | XCUITest step | simctl commands | Resets |
|---|---|---|---|---|---|---|---|---|---|---|
| [46289628402](https://github.com/Bibleberry/Bibleberry/actions/runs/46289628402) | baseline | pass | 22m11s | 49s | 19m50s | 409.1s | 360.8s | 253.3s | 24 | 1 |
| [46289634166](https://github.com/Bibleberry/Bibleberry/actions/runs/46289634166) | baseline | pass | 10m36s | 32s | 9m03s | 94.5s | 110.0s | 282.5s | 17 | 0 |
| [46289640080](https://github.com/Bibleberry/Bibleberry/actions/runs/46289640080) | baseline | **fail** (infrastructure, simctl phase) | 18m19s | 59s | 15m18s | n/a | n/a | not reached | n/a | 1 |
| [46289631399](https://github.com/Bibleberry/Bibleberry/actions/runs/46289631399) | proposed | pass | 15m01s | 50s | 11m07s | 179.0s | 183.9s | **204.1s** | 17 | 0 |
| [46289637029](https://github.com/Bibleberry/Bibleberry/actions/runs/46289637029) | proposed | pass | 14m28s | 62s | 11m54s | 228.7s | 166.8s | **208.3s** | 17 | 0 |
| [46289643136](https://github.com/Bibleberry/Bibleberry/actions/runs/46289643136) | proposed | pass | 10m57s | 40s | 9m03s | 96.6s | 134.5s | **224.6s** | 17 | 0 |

How the columns are measured:

- **Build step** is the workflow step that compiles the app: `build` for the baseline, `build-for-testing` for the proposed variant.
- **Boot to ready** is `simctl boot` + `bootstatus` + readiness polling, summed across attempts.
- **simctl phase** is install through uninstall, including retries and the reset attempt.
- **simctl commands** counts timed simctl invocations in `summary.json` `stepTimings`.
- All per-stage values come from the harness's own `stepTimings` in each job log.

### Findings

- **The XCUITest step is about 56s (21%) shorter.**

  | Variant | XCUITest step (s) | Mean |
  |---|---|---|
  | Baseline | 253.3, 282.5 | 267.9 |
  | Proposed | 204.1, 208.3, 224.6 | 212.3 |

  The proposed runs varied by only 20s across three VMs whose boot-to-ready times ranged from 97s to 229s. That fits removing a compile whose cost tracks VM load.
- **The build step is about the same.** Baseline took 49s, 32s and 59s (mean 46.7s). Proposed took 50s, 62s and 40s (mean 50.7s). `build-for-testing` also compiles the AppUITests runner, which costs about 4s on average.
- **Net saving is about 50s of macOS time per runtime run.** About 60s of compilation also moves out of the simulator session and before boot.
- **The simctl phase is unchanged.** Healthy runs in both variants made the same 17 timed simctl commands. This phase was not modified.
- **Total job time is dominated by boot and readiness.** Boot to ready ranged from 94s to 409s. One baseline run needed a device reset (run 46289628402). Across six runs this variance outweighs the XCUITest saving, so job totals alone do not separate the variants.
- **Pass rate was 2/3 baseline and 3/3 proposed, but the difference does not come from Phase 4.** Baseline run 46289640080 failed before XCUITest, in the stage Phase 4 does not change:
  1. On device 1, `simctl terminate` timed out with the app still alive, so the harness recreated the device.
  2. On device 2, the simulator disappeared mid-run: `Simulator … state is None, expected 'Booted'`.

  This matches the earlier "simulator disappeared after relaunch" report on #257. Six samples cannot support a reliability claim either way.
- **Classification finding.** Phase 4 would classify that failure as `unknown`. The harness raises a plain `RuntimeError` when the simulator vanishes after a terminate, and the classifier selects `infrastructure` only from `SimulatorInfrastructureError`. That raise is deliberately conservative from Phase 2 (#262): it does not trigger a device reset. Reclassifying it would change recovery behavior, so it is left as `unknown` here. It is the best-evidenced candidate for a later bounded change: classify a `None` or not-booted device state as infrastructure, with a recreation if the budget remains.

### Preservation of acceptance evidence

Every proposed run reported all of the following in `summary.json`:

- fresh numeric PTY PID (`freshProcessLaunched: true`)
- `nativePreferencesGetObserved: true`
- no new crash reports
- full AppUITests pass

`uiTestProducts` named `App_App_iphonesimulator26.4-arm64-x86_64.xctestrun` with the UI target equal to the simctl-verified `Debug-iphonesimulator/App.app`. The App executable SHA-256 `cb8cadf13c3bb42ca827a4cd4758f529362e28ab4f826ecb64507ed0a442f463` was identical across the proposed runs. AppUITests therefore drove the same universal binary the lifecycle phase verified.

The baseline could not prove this. Its `xcodebuild test` rebuilt the App.

## Evaluated and not changed

- **CoreSimulator service restart:** not implemented. The only bounded recovery today is one device recreation, and in baseline run 46289628402 it recovered from a slow first boot. No sample here, and no recorded failure since #418, shows a recreated device failing while a restarted `CoreSimulatorService` would have succeeded. The worst recent case, run [46284606405](https://github.com/Bibleberry/Bibleberry/actions/runs/46284606405), was a VM-wide slowdown: every `simctl list` took 20–37s. A restart could not fix that. Restarting the service also tears down state that the diagnostics capture. Revisit only if a classified `infrastructure` failure recurs after a reset on a runner where the restart is shown to help.
- **Fewer polls and simctl calls:** not changed. The proposed run uses the same 17 timed simctl commands as a healthy baseline. They are the lifecycle evidence itself: install, two launches with identity checks, terminations with postconditions, screenshots and uninstall. Readiness polling already stops as soon as the simulator is ready. Fixed sleeps total 13s, which is small next to the boot and readiness variance.
- **Merging the simctl phase into XCUITest:** not done. AppUITests cannot prove host PID identity, a fresh relaunch PID, the native Preferences bridge call, or crash scans. Folding those in would need app-side probes, which are product code outside this scope. Both phases stay.
- **Larger or paid runners:** not evaluated. This is reserved under [§1A](../ai-development-protocol.md#1a-owner-authority-and-standing-delegation).

## Residual risks

- Six hosted samples, five of which reached XCUITest, cannot establish long-term reliability. Boot and readiness on shared `macos-26` VMs varied from 94s to over 400s and dominate total time in both variants.
- `test-without-building` relies on the `.xctestrun` format. A future Xcode that changes its layout would fail closed as `harness` before boot, not silently test a different app.
- The build-only job now also compiles the AppUITests runner, which adds a few seconds and catches UI-test compile errors earlier.
