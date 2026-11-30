# R13 trusted Challenge screen order

[Jade Kestrel #475](https://github.com/Bibleberry/Bibleberry/issues/475) supplies a private published-content lookup and a local resolution proof for R13-0 §4.2. The account transaction still uses the accepted TX1 payload and receipts.

## Private lookup

`createTrustedScreenOrderReader` belongs to the server-only `src/accountVerification` boundary. It shares the award verifier's published Sanity reader, approved dataset allowlist and server-controlled UTC−12 civil-date floor. The only lookup input is a canonical `cms:<publishedSanityBaseId>`. The lookup uses that exact document ID, the published perspective, the non-CDN API and the award verifier's pinned fetch with redirect refusal, a timeout and a response size cap. The runtime provides the Sanity project, dataset, clock and read credential.

The query reuses the reader Gateway's dual-path release filter and Challenge detail projection. A monthly assignment is authoritative and its linked, scheduled slot must already be released at the UTC−12 civil date. An unslotted legacy Challenge needs a valid reached `releaseAt` instant. A fresh read rechecks release even if the Challenge revision is unchanged, since a withdrawal or reassignment can happen on the month document. Gateway validation and the reader's own Challenge mapper ensure that content can produce the same screen IDs the reader persists. Review, withdrawal, missing or ambiguous assignments and malformed content fail closed.

A successful lookup returns the canonical Challenge ID, Sanity document `_rev` and the exact reader IDs in CMS array order. The private lookup returns no screen bodies or account state. No route or client module imports this capability.

## Resolution proof

`compareFreshPositions` compares one admitted pair for a single uncompleted Challenge. Each concrete screen position must carry the trusted content revision captured with it. For unequal screens the comparison requires a fresh lookup, matching revisions for the concrete positions and exact ID membership. An initial position without a screen sorts before the first published screen. The comparison returns the winning side and leaves the two original records in the caller's custody. Dates and lexical ordering play no role in this decision. Identical screens produce `sameScreen`; the transaction's existing later-date rule applies. Unavailable order, stale or absent revision, or missing screen ID produces `unresolved` so the caller retains the account position and evidence. Completion and single-sided records stay with the existing transaction rules.

The content lookup proves which IDs were published in which order for a revision. Admission of the pair to the trusted caller is a separate prerequisite. A supplied string matching the CMS revision carries no proof that a reader supplied an independently admitted position.

## Transaction boundary and follow-on

`AccountTransportCommitPayload` carries a premerged envelope. Under R13-0, the client can retain the account position in that envelope and send the competing guest position only in `unresolvedItems`. TX1 stores this item with `origin: clientReported` and rebuilds each position from screen ID and date. Its `serverDetected` items likewise capture candidates based partly on the submitted envelope, with no content revision. The current account resume row also lacks content revision. A later CMS read cannot retroactively bind those records to a revision or admit the missing guest-side input.

The next integration slice needs a coordinated transaction contract for a fresh, separately admitted guest position and its source revision, plus revision-bound account positions. Bind both to the canonical Challenge and authenticated account. Specify how a current published projection remains valid at the write boundary, including edits or withdrawals after the lookup. Apply the decision under TX1's per-account lock and revision check, with completion still taking precedence. Keep original evidence and receipts immutable. A new receipt must bind the submitted guest fingerprint and reflect what actually committed. Use the existing receipt-gated guest clearance. Existing positions without trusted revision provenance remain conservative until an approved path supplies it.

Local tests derive their screen fixtures from the accepted reader adapter fixture and exercise both release paths, distinct and identical positions, initial start, missing and stale revisions, deleted IDs and the public/private boundary. The guarded PostgreSQL regression covers competing positions carried only as evidence, forged order/revision metadata, receipt replay, completion, isolation and concurrency.
