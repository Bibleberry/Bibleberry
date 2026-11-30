# Bibleberry — Current Project Status

This is an evidence and navigation entry point, not a live dashboard or an authorization to work. Verify the current `main` SHA, relevant Issues **including comments**, PR heads, source and applicable checks before acting. A dated checkpoint, Issue state, merged PR, or green check alone does not establish full acceptance or release.

## Find the source for the task

| Need | Start here |
| --- | --- |
| Current assignments, ownership and next actions | [Open Issues](https://github.com/Bibleberry/Bibleberry/issues?q=is%3Aissue+is%3Aopen), the Bibleberry Development project board where accessible, and [open PRs](https://github.com/Bibleberry/Bibleberry/pulls). Read the originating Issue and its comments, linked PRs and exact heads; metadata can be incomplete or misleading. A closed Issue can still have outstanding work. |
| Accepted implementation and verification | Inspect [main commits](https://github.com/Bibleberry/Bibleberry/commits/main/), relevant merged PRs, source and their exact-SHA review and [Actions runs](https://github.com/Bibleberry/Bibleberry/actions). Verify what actually ran, including skipped jobs, and whether evidence covers the candidate and environment. |
| Sequence and dependencies | The [canonical roadmap](../product/application-development-roadmap.md#3-authoritative-dependency-based-implementation-phases) and its [remaining program](../product/application-development-roadmap.md#6-dependency-aware-remaining-engineering-program), not a dated “next action” here. |
| Alpha acceptance | [Internal Alpha Readiness](internal-alpha-readiness.md#internal-alpha-gates--initial-status) defines gates and scope decisions. Its November 19 code snapshot and gate statuses were **not reverified** at the November 27 annotation; obtain candidate-specific evidence before claiming a pass or Go. |
| Product, editorial and implementation authority | [Approved reader specification](../product/2026-11-08-approved-reader-experience-and-month-screen.md), [CMS architecture](../architecture/content-management-and-publishing.md), and the specific authorized Issue. The [AI Development Protocol](../ai-development-protocol.md) and [development workflow](../development-workflow.md) govern process. Dev owns delegated technical scope and dispatch; Review owns protected merge; Aaron retains the reserved decisions in [§1A](../ai-development-protocol.md#1a-owner-authority-and-standing-delegation), including production release. Alexis retains theological and editorial authority. Approval, implementation, verification, merge and release are distinct. |
| Reader implementation | [R06 shell](../../src/readerShell/README.md) is the active reader path; `src/App.tsx` is the frozen legacy shell, bug-fix-only pending authorized retirement. Feature-gated source is not proof of a connected or accepted experience. |

### Exceptional obligations

Do not rely only on open-assignment metadata. For Review's continuing naturally occurring negative-check evidence obligation, see [Ancient Codex #377 owner direction](https://github.com/Bibleberry/Bibleberry/issues/377#issuecomment-7245254161) and [partial evidence](https://github.com/Bibleberry/Bibleberry/issues/377#issuecomment-7250870096); intentional failures or attempted mutations require separate authorization. The Issue body predates those comments.

[Drifting Comet #333](https://github.com/Bibleberry/Bibleberry/issues/333) was reopened for its remaining live rehearsal obligations ([Dev reconciliation](https://github.com/Bibleberry/Bibleberry/issues/333#issuecomment-7259420793)). [Merged PR #396](https://github.com/Bibleberry/Bibleberry/pull/396) is preparation, not completed rehearsal. Consult the Issue and [procedure](../testing/drifting-comet-stage-a1-preflight.md) for the actual pending decisions, operator authorization and evidence. [Tidal Marlin #334](https://github.com/Bibleberry/Bibleberry/issues/334) likewise retains final candidate replay and operational obligations after its interim preflight merge.

## Evidence and limits

**November 29, 2026 checkpoint (ET):** accepted [main `b18e3d7`](https://github.com/Bibleberry/Bibleberry/commit/b18e3d79ea37a4bedcbb766cc659406213fb484b).

- **M1 connected reader:** [Saffron Pavilion #328](https://github.com/Bibleberry/Bibleberry/issues/328#issuecomment-7267691125) remains the final integrated qualification record. Connected production-code browser evidence exists against synthetic gateway fixtures; F1/F4/F3 corrections [#410](https://github.com/Bibleberry/Bibleberry/pull/410), [#404](https://github.com/Bibleberry/Bibleberry/pull/404), [#413](https://github.com/Bibleberry/Bibleberry/pull/413) are merged, with further Notebook/tablet evidence in [#430](https://github.com/Bibleberry/Bibleberry/pull/430)/[#432](https://github.com/Bibleberry/Bibleberry/pull/432). Final exact-artifact replay, remaining corrections including [#419](https://github.com/Bibleberry/Bibleberry/issues/419), and scoped acceptance are not established by those merges. Use the [connected G09 evidence matrix](../testing/r06-connected-acceptance.md) as dated evidence and #328 for subsequent dispositions.
- **M2 private internal alpha:** [#260 owner scope](https://github.com/Bibleberry/Bibleberry/issues/260#issuecomment-7042529764) remains protected web, guest-only, manual Studio in existing private staging. Follow #333/#334 and the [alpha operations gate #336](https://github.com/Bibleberry/Bibleberry/issues/336). No full-month live rehearsal, final candidate acceptance or alpha Go established here.
- **Later account/native qualification:** [#445](https://github.com/Bibleberry/Bibleberry/pull/445) records actual disposable local Supabase OTP delivery and verification, not hosted acceptance. Isolated account UI/feedback [#443](https://github.com/Bibleberry/Bibleberry/pull/443)/[#444](https://github.com/Bibleberry/Bibleberry/pull/444) and native ingress [#441](https://github.com/Bibleberry/Bibleberry/pull/441) are accepted implementation increments, not complete account recovery or physical-device proof. [#22](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7267691593) records proposed next account integration, not a product decision or dispatch.

Recheck live state rather than treating this checkpoint as current indefinitely.

The [R05 #63](https://github.com/Bibleberry/Bibleberry/issues/63) live staging acceptance is a **single-Challenge** historical proof, not full-month, hosted-account, physical-device or whole-application acceptance. [PR #396](https://github.com/Bibleberry/Bibleberry/pull/396) records additional checks and explicit unperformed steps at its own checkpoint. For other claims, follow their scoped evidence; absence of evidence here is not a claim of failure.

The approved dataset boundary is `production` and `staging` only; the former `berrymark-development` dataset was deleted, not a third environment to recreate. See the [historical owner-confirmed checkpoint](https://github.com/Bibleberry/Bibleberry/blob/4b36187cb3423756724ae191aad8ad58af6a8d1f/docs/project/current-status.md#L93) and [standing protocol](../ai-development-protocol.md#0-project-context-and-continuity-between-ai-sessions). Verify actual service state separately before any authorized operation.

## Historical checkpoints

- [November 29 first compact status snapshot](https://github.com/Bibleberry/Bibleberry/blob/b18e3d79ea37a4bedcbb766cc659406213fb484b/docs/project/current-status.md) preserves the earlier Gilded Hinge navigation/evidence checkpoint.
- [Complete preceding status file at accepted main `4b36187`](https://github.com/Bibleberry/Bibleberry/blob/4b36187cb3423756724ae191aad8ad58af6a8d1f/docs/project/current-status.md): November 22 substantive reconciliation and older snapshots, with the November 27 date stamp explicitly **not** a new reconciliation. Headings such as “LATEST” and proposed next actions in that file are historical, not current instructions.
- [November 5 baseline](status-history/2026-11-05.md) and [legacy prototype README](status-history/legacy-prototype-readme.md) remain frozen historical records. Their relative links should be read in their original context.

## Maintenance

Follow the [protocol's checkpoint and one-writer rules](../ai-development-protocol.md#0-project-context-and-continuity-between-ai-sessions): add a concise dated entry only for a meaningful verified milestone or blocker, with evidence, limitations and next step. Keep assignments, detailed diagnostics and reviews in their Issues/PRs; do not mirror live GitHub inventories here. Preserve prior evidence and distinguish proposals from accepted work and owner decisions.
