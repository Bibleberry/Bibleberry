# Bibleberry — Current Status

This page gives orientation: where the project broadly stands, what is active, and what comes next. It is not a live board. Issues, PRs and `main` are the record, so check them when a decision depends on exact state.

**Last updated:** December 2, 2026, at accepted `main` [`407a92a`](https://github.com/Bibleberry/Bibleberry/commit/407a92aa7a8aa6aa9065d3d9a35b7dd2efcd1491) (Mnemonic North #508).

## How we work

Aaron directs the project and commissions work directly. Admin is his continuing AI collaborator. Engineering agents deliver coherent commissions under one short protocol. There are no departments.

- [Admin](../ai-operations/departments/general-administration.md): who Admin is and how Admin works.
- [Admin memory](../ai-operations/admin-memory.md): decisions, reasons and lessons.
- [Admin succession](../ai-operations/handoff-standard.md): the two changeover prompts.
- [AI Development Protocol](../ai-development-protocol.md): who decides, commissions, PRs, verification, merge and safety.

<a id="evidence-and-limits"></a>

## Where the product stands

- **Reader.** The R06 shell (`src/readerShell/`) is the active reader. Its four tabs are Today, Library, Collections and Settings. It is connected to the release gateway and covered by synthetic-fixture browser suites. On December 2 Aaron simplified launch scope ([#531](https://github.com/Bibleberry/Bibleberry/issues/531)): the Shelf, Active Focus, the post-rollover continuation offer, Browse All Months, Library and Collections search, palettes, the Appearance screen and the Today account invitation are retired; Library shows Foundations, Resources and past months directly. On December 3 ([#534](https://github.com/Bibleberry/Bibleberry/issues/534)) Settings replaced More, Ministry News moved into Library, tab selection opens each landing, the manual month selector was retired and Monthly Discoveries moved above the Challenge list. The legacy `src/App.tsx` shell is frozen and will be retired before launch ([Dawn Elm #519](https://github.com/Bibleberry/Bibleberry/issues/519)).
- **Content delivery.** On December 1, Aaron settled fourteen product decisions on [Golden Harvest #504](https://github.com/Bibleberry/Bibleberry/issues/504); [Admin memory](../ai-operations/admin-memory.md#product-decisions-worth-remembering) summarizes them. Accepted on `main` since then:
  - Technical publication eligibility replacing editorial approval gates ([#520](https://github.com/Bibleberry/Bibleberry/pull/520)).
  - Monthly release compatibility and versioned monthly delivery ([#522](https://github.com/Bibleberry/Bibleberry/pull/522), [#525](https://github.com/Bibleberry/Bibleberry/pull/525)).
  - The offline content-package validator and lifecycle planner ([#521](https://github.com/Bibleberry/Bibleberry/pull/521), [#524](https://github.com/Bibleberry/Bibleberry/pull/524)).

  v2 monthly publication on the live staging service is still held until delivery is qualified.
- **Staging.** Private staging (Sanity datasets `production` and `staging` only) has historical single-Challenge proof ([#63](https://github.com/Bibleberry/Bibleberry/issues/63)). The deployed staging Worker predates the current delivery code ([#334](https://github.com/Bibleberry/Bibleberry/issues/334)).
- **Not yet established:**
  - Full M1 connected-reader acceptance ([#328](https://github.com/Bibleberry/Bibleberry/issues/328), [#419](https://github.com/Bibleberry/Bibleberry/issues/419)).
  - A live month rehearsal and the M2 private alpha Go ([#333](https://github.com/Bibleberry/Bibleberry/issues/333)–[#336](https://github.com/Bibleberry/Bibleberry/issues/336)).
  - Real hosted accounts ([#452](https://github.com/Bibleberry/Bibleberry/issues/452)).
  - Native device acceptance.
  - Public launch.

  The [Internal Alpha Readiness](internal-alpha-readiness.md) gates and the [roadmap](../product/application-development-roadmap.md) still describe what remains.

## Active work

- **Golden Harvest: get real content into the reader** ([#504](https://github.com/Bibleberry/Bibleberry/issues/504)). This is the current priority. [PR #527](https://github.com/Bibleberry/Bibleberry/pull/527) is open and awaiting Aaron. It contains the structural Scripture contract (no per-passage rights flag or source proof; artwork rights kept) and a working `check`/`apply`/`remove` staging import. After it merges:
  1. Convert the December corpus into an import package and run `check`.
  2. Aaron authorizes the staging `apply`.
  3. Read the content through the local Worker until the staging Worker is redeployed.
  4. Resume hands-on testing.

  [#526](https://github.com/Bibleberry/Bibleberry/pull/526) (Draft) and the source-proof scope of [#513](https://github.com/Bibleberry/Bibleberry/issues/513) and [#514](https://github.com/Bibleberry/Bibleberry/issues/514) are superseded by #527. Close or narrow them when #527 merges.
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

1. Aaron reviews and merges #527, then authorizes the first staging import.
2. Populated hands-on testing with Admin, with fixes commissioned directly from what testing shows.
3. Commission the remaining December 1 program in coherent pieces, ordered by what testing shows matters most.

## Historical checkpoints

These are frozen records. Their next actions and role assignments are historical.

- [Status as of December 2, 2026, before the governance reset](https://github.com/Bibleberry/Bibleberry/blob/407a92aa7a8aa6aa9065d3d9a35b7dd2efcd1491/docs/project/current-status.md): the November 30 evidence checkpoint, which covers M1/M2/account evidence limits in detail, plus the Librarian maintenance procedure.
- [November 29 reconciled status](https://github.com/Bibleberry/Bibleberry/blob/fb8b7f565103e8ddb7772e033a39fcb74ab1faa6/docs/project/current-status.md) and the [first compact snapshot](https://github.com/Bibleberry/Bibleberry/blob/b18e3d79ea37a4bedcbb766cc659406213fb484b/docs/project/current-status.md).
- [Full status file at `4b36187`](https://github.com/Bibleberry/Bibleberry/blob/4b36187cb3423756724ae191aad8ad58af6a8d1f/docs/project/current-status.md): the November 22 reconciliation and older snapshots.
- [November 5 baseline](status-history/2026-11-05.md) and [legacy prototype README](status-history/legacy-prototype-readme.md).

## Keeping this page useful

Update this page when something material changes: a milestone, a new priority, a blocker or a decision. Keep it short. Keep the detail in Issues and PRs. Don't mirror live inventories here.
