# Bibleberry — Current Status

This page gives orientation: where the project broadly stands, what is active, and what comes next. It is not a live board. Issues, PRs and `main` are the record, so check them when a decision depends on exact state.

**Last updated:** December 4, 2026 ET; includes populated October–December reader testing and protected remote iPhone preview.

## How we work

Aaron directs the project and commissions work directly. Admin is his continuing AI collaborator. Engineering agents deliver coherent commissions under one short protocol. There are no departments.

- [Admin](../ai-operations/departments/general-administration.md): who Admin is and how Admin works.
- [Admin memory](../ai-operations/admin-memory.md): decisions, reasons and lessons.
- [Admin succession](../ai-operations/handoff-standard.md): the two changeover prompts.
- [AI Development Protocol](../ai-development-protocol.md): who decides, commissions, PRs, verification, merge and safety.

<a id="evidence-and-limits"></a>

## Where the product stands

- **Reader.** The R06 shell (`src/readerShell/`) is the active reader. Its four tabs are Today, Library, Collections and Settings. It is connected to the release gateway and covered by synthetic-fixture browser suites. On December 2 Aaron simplified launch scope ([#531](https://github.com/Bibleberry/Bibleberry/issues/531)): the Shelf, Active Focus, the post-rollover continuation offer, Browse All Months, Library and Collections search, palettes, the Appearance screen and the Today account invitation are retired; Library shows Foundations, Resources and past months directly. On December 3 ([#534](https://github.com/Bibleberry/Bibleberry/issues/534)) Settings replaced More, Ministry News moved into Library, tab selection opens each landing, the manual month selector was retired and Monthly Discoveries moved above the Challenge list. [PR #537](https://github.com/Bibleberry/Bibleberry/pull/537) removed backward controls from the initial Challenge and Monthly Introduction screens; owner walkthrough confirmed the Challenge behavior. These are current working refinements, not final launch design acceptance. The legacy `src/App.tsx` shell is frozen and will be retired before launch ([Dawn Elm #519](https://github.com/Bibleberry/Bibleberry/issues/519)).
- **Content delivery.** On December 1, Aaron settled fourteen product decisions on [Golden Harvest #504](https://github.com/Bibleberry/Bibleberry/issues/504); [Admin memory](../ai-operations/admin-memory.md#product-decisions-worth-remembering) summarizes them. Accepted on `main` since then:
  - Technical publication eligibility replacing editorial approval gates ([#520](https://github.com/Bibleberry/Bibleberry/pull/520)).
  - Monthly release compatibility and versioned monthly delivery ([#522](https://github.com/Bibleberry/Bibleberry/pull/522), [#525](https://github.com/Bibleberry/Bibleberry/pull/525)).
  - The offline content-package validator and lifecycle planner ([#521](https://github.com/Bibleberry/Bibleberry/pull/521), [#524](https://github.com/Bibleberry/Bibleberry/pull/524)).

  [Golden Harvest #527](https://github.com/Bibleberry/Bibleberry/pull/527) merged, and 32 actual December Worship documents were imported into Sanity staging. The owner has exercised the content through a local release gateway and local R06 reader ([#504 evidence](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7354378657)). This is exploratory local testing, not deployed staging Worker qualification. V2 monthly Discovery and award delivery merged in [#539](https://github.com/Bibleberry/Bibleberry/pull/539); the first December thematic Card was earned, viewed, collected and acknowledged in the local reader. [#541](https://github.com/Bibleberry/Bibleberry/pull/541) simplified Card and Discovery authoring. October's actual Forevergreen Generosity publication has also been imported (32 documents, all verified on readback), and its historical Challenge completion persisted after refresh without changing December's progress ([#504 evidence](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7394502722), [isolation](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7394540023), [persistence](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7394550274)). October's four Cards were subsequently authored and associated manually; November Sabbath was imported as a complete package (36 documents, 5 images, verified readback). Historical Cards were earned in both months and appeared alongside December's Card, with aggregated Today notification and dedicated new-discoveries view. Saving Scripture from an unfinished Challenge and browsing by Bible book worked. See [publishing reconciliation](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7429316222) and [Saved Scripture evidence](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7401653919). Full-month awards, Card sharing, saved Scripture refresh persistence and account synchronization remain unverified.
- **Staging.** Both Sanity datasets remain private. The owner uploaded a reproducible R06 artifact built from `8c0af994` as a **non-promoted private Cloudflare version preview** on December 4; real December teaching, first-use tutorial and Challenge navigation through the Finish screen were observed on iPhone. The exact build, version and security checks are recorded in [#334](https://github.com/Bibleberry/Bibleberry/issues/334#issuecomment-7417959472). GitHub Access authentication now works from fresh mobile Chrome after an owner-operated identity-provider/allowlist update ([evidence](https://github.com/Bibleberry/Bibleberry/issues/334#issuecomment-7419938661)); repeat anonymous probes after the policy change. No stable-traffic promotion was executed; prior active deployment not independently rechecked afterward. Completion/reload, full perimeter and recovery compatibility, formal integrated candidate and alpha acceptance remain outstanding. Cloudflare login is not Bibleberry account synchronization.
- **Not yet established:**
  - Full M1 connected-reader acceptance ([#328](https://github.com/Bibleberry/Bibleberry/issues/328), [#419](https://github.com/Bibleberry/Bibleberry/issues/419)).
  - A live month rehearsal and the M2 private alpha Go ([#333](https://github.com/Bibleberry/Bibleberry/issues/333)–[#336](https://github.com/Bibleberry/Bibleberry/issues/336)).
  - Real hosted accounts ([#452](https://github.com/Bibleberry/Bibleberry/issues/452)).
  - Native device acceptance.
  - Public launch.

  The [Internal Alpha Readiness](internal-alpha-readiness.md) gates and the [roadmap](../product/application-development-roadmap.md) still describe what remains.

## Active work

- **Golden Harvest: populated reader testing and product refinement** ([#504](https://github.com/Bibleberry/Bibleberry/issues/504)). Actual October, November and December teaching and four provisional Cards per month are in staging. Manual and bulk authoring exercised; do not indiscriminately reimport over Studio edits. The private packages and artwork remain outside the repository; preserve reserved rehearsal data. Current work is ordinary mobile use and design thinking: Collections/Field Notebook identity, Saved Scripture passage access, badges and evolving Discovery teasers (no final redesign). Agreed technical follow-up: [shared citation validation contract](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7401310950); investigate sharing and fix existing citation metadata safely. No new engineering commission or service write authorized by this status.
- **Remaining December 1 program.** Open Issues exist for:
  - availability and awards ([#515](https://github.com/Bibleberry/Bibleberry/issues/515)),
  - flexible blocks ([#516](https://github.com/Bibleberry/Bibleberry/issues/516)),
  - launch publishing and communications ([#517](https://github.com/Bibleberry/Bibleberry/issues/517)),
  - notifications ([#518](https://github.com/Bibleberry/Bibleberry/issues/518)),
  - legacy retirement ([#519](https://github.com/Bibleberry/Bibleberry/issues/519)),
  - live cutover of publication eligibility ([#512](https://github.com/Bibleberry/Bibleberry/issues/512)).

  Commission them as coherent outcomes when they become the priority.
- **Open obligations that are easy to miss:**
  - [Ancient Codex #377](https://github.com/Bibleberry/Bibleberry/issues/377) still wants naturally occurring negative evidence for the required CI checks ([owner direction](https://github.com/Bibleberry/Bibleberry/issues/377#issuecomment-7245254161)). Collect it when it arises; do not stage failures.
  - [#333](https://github.com/Bibleberry/Bibleberry/issues/333) and [#334](https://github.com/Bibleberry/Bibleberry/issues/334) keep their live rehearsal and candidate obligations after their preparatory merges.

## Next steps

1. Continue ordinary use on the protected phone preview and local reader. Distinguish defects from interaction refinements and unsettled product purpose; review onboarding and reader-facing language. Preserve test evidence without promoting the preview.
2. Commission bounded citation-contract repair and other coherent outcomes when Aaron chooses. Explore Collections, Field Notebook and Saved Scripture together before redesign. Extend the corpus with representative Foundations, Resources and News as useful; verify full-month earning, historical reconciliation and saving/sharing.
3. Recheck post-policy Access and qualify the actual integrated candidate under #328/#334–#336 before hosted/native acceptance. Owner controls service writes and promotion.

## Historical checkpoints

These are frozen records. Their next actions and role assignments are historical.

- [Status as of December 2, 2026, before the governance reset](https://github.com/Bibleberry/Bibleberry/blob/407a92aa7a8aa6aa9065d3d9a35b7dd2efcd1491/docs/project/current-status.md): the November 30 evidence checkpoint, which covers M1/M2/account evidence limits in detail, plus the Librarian maintenance procedure.
- [November 29 reconciled status](https://github.com/Bibleberry/Bibleberry/blob/fb8b7f565103e8ddb7772e033a39fcb74ab1faa6/docs/project/current-status.md) and the [first compact snapshot](https://github.com/Bibleberry/Bibleberry/blob/b18e3d79ea37a4bedcbb766cc659406213fb484b/docs/project/current-status.md).
- [Full status file at `4b36187`](https://github.com/Bibleberry/Bibleberry/blob/4b36187cb3423756724ae191aad8ad58af6a8d1f/docs/project/current-status.md): the November 22 reconciliation and older snapshots.
- [November 5 baseline](status-history/2026-11-05.md) and [legacy prototype README](status-history/legacy-prototype-readme.md).

## Keeping this page useful

Update this page when something material changes: a milestone, a new priority, a blocker or a decision. Keep it short. Keep the detail in Issues and PRs. Don't mirror live inventories here.
