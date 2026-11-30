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
routes, restoration, and reader state. Its test host connects the Back
adapter through `connectBackNavigation`, which supplies the live frame,
browser receipt and guarded nested dispatch. The harness clicks explicit
enabled Close/Exit controls for host-owned surfaces. The App listener and
gateway data are simulated.

On the Harbor Irisgate base `60c0745`, the harness reproduced a stale
browser POP displacing a newer recovery screen. Open Library → Browse All
Months, set
`window.amberBack.deferBack = true`, and call
`window.amberBack.emitBack({ canGoBack: true })`. Once `releaseBack` is set,
call `window.amberBack.emitUrl('invalid warm URL')` and wait for Challenge
unavailable. Calling `window.amberBack.releaseBack()` let the older Library
entry replace the recovery view.

The regression cases release the same real browser POP after invalid and
authorized ingress. The shell keeps the newer frame and returns the browser
to its winning entry using the managed receipts. A replacement retains the
receipt and a push extends the chain, so ordinary Back and Forward can
still revisit the original entries. Exit and Finish remain tied to the
current authorized Challenge and its existing participation action. The
test host can also hold the compensating traversal to exercise duplicate
events and interactions while that traversal is pending.

No production Back subscription is installed. With
`disableBackButtonHandler: true` the
installed App plugin initializes its Android callback disabled. These
results cover browser simulation. Installed Android delivery, gestures,
system behavior and physical device acceptance remain unverified.
