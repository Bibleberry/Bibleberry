# Zenith Aster account recovery evidence

The loopback harness mounts the existing Saved Scripture collection, Shelf, Earned Card thumbnail
and Card viewer from one verified readback. It supplies no participation or Shelf store, no
commit port to the recovery reader, and no acknowledgement, rollover, or Challenge host.
Scripture search and citation details and opening an available Card are local view interactions.
Shelf controls are disabled and Saved Scripture removal is unavailable. The harness does not
open reading routes or change viewed, acknowledgement, or sharing state.

Run from the repository root:

```sh
node --experimental-strip-types --test tests/accountRecovery/*.test.ts
npx playwright test --config tests/accountRecovery/playwright.local.config.ts
```

The local Playwright config follows the isolated account harness convention under
`tests/accountIntegration/`. Run it explicitly from a checkout with Chromium installed.
The unit tests inject the existing authorized read interface and a clock. Chromium runs the
existing PostgREST read adapter with an injected fetch double and synthetic verified-session
fixtures. The double deliberately answers after abort. Tests intercept synthetic art locally
inside Playwright and assert browser storage mutations are absent. These checks do not exercise
real OTP, RLS, PostgREST, or independent devices.

## Integration boundary

Dev's next connected slice is to bind the projection to the verified host's installation
lifecycle and supply a reader-released content catalog from the gateway. Publish installation
replacement and loss of authority synchronously, dispose on host teardown, and replace the
catalog with a fresh recovery reader when its release authority changes. Then repeat the
browser scenarios with two independent authorized clients on a guarded disposable stack.
Normal reader activation and account writes require separate work.

The projection accepts earned membership only from the authorized earned collection, whose
current SQL readback omits provisional claims from the envelope. Trusted Card admission can
keep `clientReported` date provenance. Card art requires a matching, currently released
document and asset revision, and the view uses the catalog's approved asset. A missing or
mismatched snapshot can retain verified award metadata without showing art. Challenge-linked
citations require the released source; source-less records remain citation metadata. Unresolved
reading cursors stay opaque and retain TX1's unresolved marker. They do not drive navigation.
The revision high-water marks live in memory for the life of the recovery reader.
