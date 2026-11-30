# G08 merge feedback handoff

The future account-enabled host can create one `createMergeFeedbackModel` observer per `AccountSessionController` and mount `MergeFeedback` as an inline status surface before restore or sign-in. Call `dispose()` when the observer's owner shuts down. The host owns normal reader navigation and any sign-in action. This surface contains provisional status copy and uses the existing controller for permitted transfer retries. [Approved G08 requirements](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058577267)

## Evidence and recovery

- Provide the guest input and reconciliation context captured for the original attempt plus the authorized transport's exact committed envelope. Capture the input before transfer and hold it transiently within the active account scope until feedback verification finishes. The model matches the guest fingerprint and the committed account, revision, namespace and schema. Category claims use guest-origin records in the committed envelope. Shelf copy requires a coordinator displacement notice, a displaced guest selection and the corresponding retained account Shelf in that envelope.
- A duplicate response can contain a later account envelope or a newly computed proposal. An acknowledged duplicate is suppressed. An unseen duplicate needs the original committed outcome and envelope for that same receipt to support confirmation. When those are unavailable the surface stays unverified. A verified transfer with no attributable activity stays quiet.
- Pass the active account's original attempt key through `getRetryKey` so a controller-marked retryable failure can reuse the key and the host's configured reconciliation and clearance options. Verification and acknowledgement errors use a read/recheck path. Where evidence remains incomplete, an account-enabled host must resolve it through its existing sync flow before the component can confirm transfer. Rechecks perform no account write or guest clearance.
- The controller and coordinator still own write, idempotency, retention and clearance. A valid receipt can precede a presentation failure such as acknowledgement storage becoming unavailable. Feedback reports its verification state without making a promise about the current contents of guest storage.

## Acknowledgement contract

Supply `MergeAcknowledgements` with a durable, account-scoped read and atomic claim. In the existing in-memory and transactional transport contracts, each new receipt advances the account revision once and duplicate delivery keeps that revision. The account and revision are therefore sufficient for the acknowledgement identity. The interface receives no credentials, email, idempotency string, fingerprint or guest record values. The synthetic browser harness uses browser-local storage for its own fixture keys.

Claim precedes display to prevent repeats across reloads or concurrent observers. A crash or account switch after the durable claim and before rendering can skip the announcement. The model cancels pending work on account changes and consults the current observer generation before presenting any asynchronous result. A production backing store, its retention and account lifecycle rules, and any decision to close the claim-to-render gap belong to future account-enabled composition. There is no reader persistence adapter or guest-alpha mount in this change.

## Local verification

Run `node --experimental-strip-types --test tests/accountFeedback/*.test.ts` and `npx playwright test --config tests/readerShell/playwright.config.ts tests/readerShell/account-feedback/shell.spec.ts`. The browser harness uses synthetic accounts, an in-memory account transport, and fixture acknowledgement keys. Its desktop and mobile Chromium cases exercise keyboard focus, accessible status semantics, pending/error/retry, Shelf copy and duplicate delivery.
