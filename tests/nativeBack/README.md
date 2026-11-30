# Amber Brook — R06 native Back

`createCapacitorBackSource` adapts the installed `@capacitor/app@8.1.2`
`App.addListener('backButton', …)` API. It registers only on Android, dynamically
loads the App module, and removes only its own listener handle. Late callbacks
from disposed or superseded subscriptions are ignored. Capacitor provides
`canGoBack` as a WebView history hint without a press identifier. R06 uses its
own history receipts, and the adapter subscribes only to the plugin event
despite the Android plugin also emitting a document event. Same-turn callbacks
coalesce. The R06 host guards pending work across turns.

The platform-neutral bridge reads the current R06 frame and its live browser
receipt. A surface-owned dismissal takes precedence. A focused in-session
Challenge may use the exact existing Exit action after its return origin is
checked against the active R06 route. Calling the existing control preserves
its interruption write. External Challenges and unavailable/error frames
retain their explicit reader controls. Focused first-use guidance has actions
that change onboarding state or continue for the session after a save failure.
An ordinary first-use dismissal without those side effects is unavailable.
An active surface without a known, available dismissal blocks lower-priority
navigation.

Ordinary nested Back dispatches through the existing revision-guarded
controller. It requires that the R06 model selects its browser Back effect
for the intended predecessor. The shell owns history updates and focus and
scroll restoration. Root, missing predecessor, and unmanaged history leave
the bridge inert. The Android root/OS response remains an open product
decision.

## Running the proof

```sh
node --experimental-strip-types --test tests/nativeBack/*.test.ts
npx playwright test --config tests/nativeBack/playwright.local.config.ts
```

The browser suite renders `R06ReaderShell` with its actual navigation hook,
routes, restoration, and reader state. Its local Vite server observes the
hook's live busy and revision refs and uses its existing dispatch. The
injected harness clicks explicit enabled Close/Exit controls for host-owned
surfaces. This is test-only composition. The applied hook observer checks
its insertion point and fails if the hook's return shape changes. The App
listener and gateway data are simulated.

A production integration needs a supported seam for the live revision,
busy state, navigation dispatch and active surface actions. In particular,
the shared R06 hook owns coordination when a new ingress outcome commits
after a Back traversal was dispatched but before its POP arrives. To
reproduce in the harness, open Library → Browse All Months, set
`window.amberBack.deferBack = true`, and call
`window.amberBack.emitBack({ canGoBack: true })`. Once `releaseBack` is set,
call `window.amberBack.emitUrl('invalid warm URL')` and wait for Challenge
unavailable. Calling `window.amberBack.releaseBack()` then restores the older
Library entry and replaces the recovery view. The diagnostic exercised a real
browser POP with controlled scheduling. Dev owns coordination before any
production hookup.

No production Back subscription is installed. With
`disableBackButtonHandler: true` the
installed App plugin initializes its Android callback disabled. These
results cover browser simulation. Installed Android delivery, gestures,
system behavior and physical device acceptance remain unverified.
