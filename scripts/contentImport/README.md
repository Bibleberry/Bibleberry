# Content import

Loads prepared ministry content into the private **staging** Sanity dataset. The steps for an operator, including how to read the result in the app, are in the [content import runbook](../../docs/operations/content-import.md). This page is the package and command reference.

Keep packages **outside this repository**. They hold unreleased teaching.

## Commands

```sh
node --experimental-strip-types scripts/contentImport/cli.ts check  PACKAGE_DIR [--at 2026-12-01T12:00:00Z] [--json]
node --experimental-strip-types scripts/contentImport/cli.ts apply  PACKAGE_DIR [--confirm DIGEST] [--json]
node --experimental-strip-types scripts/contentImport/cli.ts remove PACKAGE_DIR [--confirm DIGEST] [--json]
```

| Command | Network | What it does |
| --- | --- | --- |
| `check` | none | Validates every document and runs the package through the gateway's own projection code. It prints what a reader would get: month open and preview times, available Challenges, breaks, later batches and News. Any document the gateway would withhold is reported with the gateway's reason. Exit 1 if anything would not be delivered. |
| `apply` | staging | Without `--confirm` it reads staging and prints the plan: create, update, unchanged or blocked per document, plus the images to upload and a digest. With `--confirm <digest>` it writes exactly that plan. |
| `remove` | staging | Without `--confirm` it lists the documents this package owns. With `--confirm <digest>` it deletes them. Images are kept. |

`apply` and `remove` read `SANITY_WRITE_TOKEN` from the environment. Arguments that look like credentials are refused. They only target `80016lrq/staging`; `SANITY_PROJECT_ID`/`SANITY_DATASET`, if set, must match.

## Package layout

```
my-package/
  manifest.json        {"packageId": "gh-2026-12", "description": "optional"}
  documents.ndjson     one Sanity document per line (or *.json arrays); all root-level files are read
  assets/cover.png     images referenced by documents (PNG, JPEG or WebP)
```

- `packageId` names the package in staging. Reuse it to apply corrections or remove the package. `manifest.documents` may list the document files explicitly.
- Documents are ordinary Sanity documents of type `challengeSeries`, `challenge`, `foundationReading`, `monthlyPublication`, `scriptureCard` or `newsArticle`, shaped like the Studio schema. Unknown fields are rejected so typos surface. Array items need stable `_key`s.
- Images use the Sanity CLI convention: `{"_type": "image", "alt": "...", "_sanityAsset": "image@file://./assets/cover.png"}`. The importer uploads the file and replaces this with an asset reference.
- References use base IDs. They can point inside the package or to documents already published in staging; the plan checks the latter.
- Retired approval or rights markers are removed with a warning. These are `reviewStatus`, `adaptationReviewed`, `editorialStatus`, reviewer fields and Scripture `usageRightsConfirmed`.

### A month of teaching (version 2)

```json
{"_id": "month-2026-12", "_type": "monthlyPublication", "yearMonth": "2026-12", "year": 2026, "month": 12,
 "title": "...", "publicationStatus": "scheduled", "releaseContractVersion": 2,
 "availableAt": "2026-12-01T05:00:00Z", "previewAvailableAt": "2026-11-23T05:00:00Z",
 "introduction": {"previewScreens": [{"_key": "p1", "_type": "introductionScreen", "blocks": [...]}],
                  "welcomeScreen": {"_type": "introductionScreen", "blocks": [...]}},
 "slots": [
   {"_key": "day-01", "_type": "monthlyCalendarSlot", "date": "2026-12-01", "dayOfMonth": 1,
    "slotStatus": "scheduled", "challenge": {"_type": "reference", "_ref": "gh-2026-12-01"}},
   {"_key": "day-26", "_type": "monthlyCalendarSlot", "date": "2026-12-26", "dayOfMonth": 26, "slotStatus": "break"}
 ]}
```

- The whole program opens at `availableAt`. Readers can read ahead, and the slot date only guides Today. To release a later batch, give that slot its own `availableAt`, which must not be earlier than the month's.
- Include only the days that have teaching. Omitted days and `break` slots are deliberate gaps, not defects. A `withdrawn` slot needs a `withdrawalReason`.
- Slot `_key` is `day-DD`. A Challenge belongs to one slot in one month.
- Preview and Welcome screens are required for a scheduled month. They are the reader's monthly introduction.
- Cards and Discoveries are optional. They are stored if supplied, but earned-Card delivery for version 2 months is not implemented yet. Teaching does not wait for them.
- `publicationStatus: "held"` keeps a month out of the reader entirely.

Each Challenge in such a month has `"releasePolicy": "monthly"` and no `releaseAt`. It has a `challengeType` (`teaching`, `discipline`, `reflection` or `memorization`), a `primaryScripture` and one or more `screens` built from the supported blocks. The supported blocks are `statementBlock`, `richTextBlock`, `scriptureBlock`, `comparisonBlock`, `visualCardsBlock`, `connectedSequenceBlock`, `reflectionBlock`, `optionalStudyBlock` and `prayerBlock`.

### Scripture

```json
{"_type": "scriptureReference", "reference": "Psalm 23:1", "translation": "WEBP",
 "textStatus": "provided", "passage": "...", "practiceStatus": "notConfigured"}
```

Supply the quotation exactly as readers should see it. Accuracy is the publisher's responsibility; the importer and gateway check only structure. Use `"textStatus": "referenceOnly"` with no `passage` to show only the citation.

### Evergreen Foundations readings

A Foundation package uses one `foundationReading` document per independently authored reading. Set `publicationStatus` to `released` only for the exact staging document that should become available, and `withdrawn: true` to suppress it. `sortOrder` is the explicit reader order; `screens` use the same nine blocks as Challenges without a monthly calendar assignment. The importer gateway preview reports whether the reading is deliverable.

## Safety properties

- **Read-only first.** `apply` without `--confirm` changes nothing. The confirm digest covers the package bytes and the staging state the plan saw, so if either changes the operator must review a fresh plan.
- **Atomic and guarded.** All document writes go in one transaction. New documents use `create`, which fails if the ID appeared meanwhile. Updates are full replacements guarded by `ifRevisionID`. A raw-perspective readback compares every written document with what was sent.
- **Ownership.** A receipt document `bibleberry-import-<packageId>` (type `bibleberryImportReceipt`, never read by the gateway) records each document's content digest. Re-running an unchanged package writes nothing. A corrected package updates only documents it wrote earlier that nobody has edited since. The plan blocks, instead of overwriting or claiming, three kinds of documents: documents edited in Studio, documents the package did not create (even if their content is identical), and Studio drafts of imported documents. A corrected package must still contain every document it imported. To drop one, run `remove` first.
- **Blocked plans.** The plan is also blocked by any of these: a slug already used by another document, a reference to a document that does not exist in staging, a Challenge already scheduled by another staging month, or the reserved January 2027 rehearsal identities and dates.
- **Removal.** `remove` deletes only owned documents that are unedited and not referenced from outside the package, and keeps all images.

## Tests

```sh
node --experimental-strip-types --test tests/contentImport/*.test.ts
```

The tests use a synthetic package (`tests/contentImport/fixturePackage.ts`) and an in-memory Sanity stand-in. That stand-in has atomic transactions, revision guards and reference integrity (`tests/contentImport/fakeSanity.ts`). No test contacts a live service.
