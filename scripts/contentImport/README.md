# Quartz River offline content import plan

Use Node 24 and the existing root dependencies. Keep working packages in a private local directory. The focused tests generate one synthetic month/Challenge/News tranche and a single pixel in temporary directories.

```sh
node --experimental-strip-types scripts/contentImport/cli.ts /path/to/private-package
node --experimental-strip-types scripts/contentImport/cli.ts --dry-run /path/to/private-package
node --experimental-strip-types --test tests/contentImport/*.test.ts
```

The command reads package files and emits a JSON report. Exit 0 means version 1 offline package checks passed. Exit 1 indicates a package or validation error. Exit 2 indicates invalid command arguments. A passing report still has `importReady: false`, `servicePreflight: "not-run"` and `delivery: "not-run"`. The CLI accepts no write, teardown, upload or credential arguments. It reads only the optional `SANITY_PROJECT_ID` and `SANITY_DATASET` overrides and rejects either if it contradicts the existing staging pins. No Sanity client, service calls or reader connection run here.

## Version 1 package

Every input uses UTF-8. Place `manifest.json` at the package root. Supply a JSON array or one document per NDJSON line, with optional blank lines. File paths use package-relative slash-separated segments. SHA-256 fields are lowercase hexadecimal and cover the exact bytes.

| Manifest field | Contract |
| --- | --- |
| `version`, `target` | `1` and exact `{"projectId":"80016lrq","dataset":"staging"}`. |
| `packageId`, `provenance` | Stable package token and `{"testOnly":true,"source":"source lineage"}`. Use truthful source lineage without ministry attribution or credentials. The test-only declaration belongs to the manifest. |
| `payload` | `path`, `format` (`json` or `ndjson`), and `sha256`. |
| `documents` | One entry per payload document with exact `id`, `type`, `intendedMonth` (YYYY-MM or null), `slotDates` (possibly empty) and `references` (unique base document IDs, excluding assets). |
| `assets` | Each entry gives the PNG Sanity `id`, local `path`, `sha256` and `rights` with `attribution`, `basis` and `scope: "private-staging-test"`. The command checks the file digest, dimensions and content-derived Sanity identity. The PNG framing check walks chunk boundaries, verifies CRCs and requires IHDR first, consecutive IDAT chunks and IEND last. Pixel decoding and legal rights verification remain pending. |
| `conflictPolicy`, `cleanup` | `"create-only"` and `{"owner":"operator-or-team","documentIds":[...],"assets":"retain"}`. Cleanup IDs must equal the exact payload inventory. |

Use stable Sanity IDs and stable keys for all array objects. Resolve references inside the tranche, including weak references. A draft-only document can be the destination of a weak reference from another draft. Use base IDs in references and include either a draft or published identity for a given base. Monthly records use `month-YYYY-MM`, Cards use `card-<slug>`, and monthly preview News uses `news-preview-YYYY-MM` with its matching month reference. Associate assigned Challenge dates with the relevant month slot entries. Deliberate gaps in this offline candidate can be represented by missing slots. Keep the January 2027 rehearsal month and its IDs and slugs, plus the `r05-3b-*` namespace, outside the tranche. Other existing identities require raw staging clearance.

The current shape subset covers Challenge Series, Challenges, months, Scripture Cards and News. News requires nonempty Portable Text. Scripture in version 1 is reference-only. Named approval metadata, legacy release/review state and server-managed fields are outside the package contract. Version 1 checks package structure, inventory and selected accepted Studio/gateway invariants. It cannot certify technical publication eligibility, final month and delivery rules, pinned WEBP fidelity, asset legal rights or actual end-to-end behavior. #512, #514 and #515 own those contract changes. The proposed #515 version 2 release fields are pending an accepted schema. Reconcile the adapters against the accepted contracts before offering a service preflight or import. No BerryMark provenance field is required.

The plan is stable for identical inputs. It binds the exact manifest and payload bytes, emits per-document canonical JSON digests (lexically sorted object keys, retained array order), and lists documented references, expected image IDs, base/draft conflict IDs and exact cleanup ownership. It omits document bodies, provenance descriptions and rights justification from the report.

## Design for a later, separately authorized staging operation

Use the existing guarded staging pattern in [R05 runbook §10](../../docs/architecture/r05-stage3-infrastructure-runbook.md#10-stage-3b-synthetic-scheduled-release-acceptance-procedure-r05-stage-3b3a) and [Drifting Comet preflight §2](../../docs/testing/drifting-comet-stage-a1-preflight.md#2-sanitized-live-read-only-preflight-evidence--operator-instructions). The fixture runner's executable scope belongs to its fixed records.

1. Bind authorization to the accepted code, exact plan digest, staging project/dataset, IDs and permissible actions. Revalidate the same input bytes immediately before service use. Require an explicit staging-only opt-in and existing authorized operator boundary. Stop on unexpected target, inadequate privilege or privacy, or inconclusive schema, rights or release checks.
2. Preflight using draft-visible raw perspective, with positive controls for the reserved fixtures. Compare exact IDs, draft/published siblings, versions, slugs, months, slot dates, asset IDs and collisions against current staging. Record preserved objects and assets. Check every reference and required asset under the accepted contract. Hold if preflight cannot rule out collisions or the write mechanism cannot protect the claimed identities from concurrent changes.
3. Apply only the authorized exact creates. Use strict create semantics and an atomic operation where possible. A retry after an ambiguous response starts with fresh raw readback. An exact match counts as a completed prior create only with a trustworthy recorded receipt and revision. Absence permits a new authorized attempt. Any partial match, changed revision, unexpected sibling or unprovable ownership holds for investigation.
4. Read back every created ID and revision in raw perspective. Compare exact identity, fields, references and asset digests against the planned content, accounting only for documented server-added metadata. Record the verified revisions and transaction/receipt under the named owner in a restricted record. Treat gateway delivery and withdrawal checks as separate evidence.
5. Under separate cleanup authorization, confirm current raw revisions match the owned readback, check for new or external inbound references across perspectives and hold on any mismatch. Use only a revision-guarded exact-ID operation or hold if the approved mechanism cannot enforce the guard. For owned records with dependencies, use a safe dependency order or authorized atomic operation. Retain all assets, including newly uploaded or shared assets. Verify raw absence of the exact owned documents, preservation of unrelated fixtures and expected gateway withdrawal. Account for caches and guest participation tied to synthetic IDs and never reuse those IDs for ministry content.
