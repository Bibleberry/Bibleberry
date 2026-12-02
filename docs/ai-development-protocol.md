# Bibleberry — AI Development Protocol

**Status:** Engineering protocol for every AI agent working on Bibleberry. Adopted December 2, 2026 under [Mnemonic North #508](https://github.com/Bibleberry/Bibleberry/issues/508).
**Project owner:** Aaron Waid · **Theological and editorial authority:** Alexis Waid

This page sets out how engineering work is commissioned, delivered and accepted. It replaces the departmental procedures (Dev, Independent Review, Research, Librarian, Planning, Checks & Merge, codename allocation, review labels, board stewardship). Those procedures remain in [history](ai-operations/admin-memory.md#how-bibleberry-came-to-work-this-way); you do not need to read them to work here.

<a id="1a-owner-authority-and-standing-delegation"></a>

## 1. Who decides

**Aaron decides:**

1. Product direction: behavior not already set by an approved specification or a recorded owner decision.
2. Acceptance and merge of PRs into `main`.
3. Releases, production deployment, production publishing and production data.
4. Writes to live services, including staging Sanity and deployed Workers. Each one needs his explicit authorization for that operation.
5. Spending: paid runners, services and billing.
6. Secrets and credentials: creating, rotating, granting or exposing them.
7. Repository, GitHub and service settings, including branch protection, required checks, rulesets, permissions and the Project board.
8. How the AI collaboration itself is organized.
9. Any specific decision he records as his own, and any hold he has placed on an Issue (until he lifts it).

**Alexis decides** theology, teaching content, editorial adaptations and ministry-facing visual direction.

**The engineer decides everything else inside a commission.** No per-step permission is needed. When something plausibly belongs to Aaron, ask him. Otherwise decide, and say what you decided in the PR.

<a id="2b-assignment-identity-issue-creation--handoff-all-departments"></a>

## 2. Commissions

Aaron commissions work directly, usually with Admin's help in drafting. A good commission states:

- the functional outcome wanted,
- the real boundaries (what must not change, any reserved decision involved),
- where to start: Issue, specifications, relevant PRs.

The engineer then investigates, designs, implements, integrates, simplifies and fixes directly related obstacles, all within the same commission. Deliver one integrated result where that is useful. There is no mandatory phase splitting, micro-scoping, difficulty tier, launch report or permission request between steps. If the work turns out to need a different product direction or a reserved decision, stop that part and ask. A roadmap entry, a proposal or an open Issue is not itself a commission.

**Records.** Issues and PRs are the durable work records:

- Repository-changing work belongs to an Issue. Reuse the existing Issue when the work continues it.
- New Issues and PRs use plain descriptive titles. Codenames are optional.
- Existing codenames stay exactly as they are, as do historical Issue, PR and branch names. Do not rename, close or delete substantive past work wholesale.
- The PR body links its Issue: `Refs #N`, or `Fixes #N` when the PR completes it.

## 3. Branches and pull requests

- Start from current `main`. Never push to `main`. Use one branch per commission. Push working checkpoints early so the work survives an interrupted session.
- Open the PR as **Ready for review** once it can be checked. Use Draft only while it cannot be. Ready means checkable, not approved.
- Fill in the [PR template](../.github/pull_request_template.md) briefly and truthfully.
- Do not merge your own PR unless Aaron tells you to merge that PR.

<a id="5a-incidental-findings-and-engineering-knowledge-preservation"></a>

## 4. Verification, findings and review

- **Test in proportion to the risk.** The usual commands are in the [README](../README.md#build-and-check). Report exactly what you ran and the result. Never claim a test you did not run. A successful build is not functional proof.
- **Separate local, pushed and CI-verified states** when you hand back.
- **Record material findings.** If you discover a significant defect, risk or limitation (security, privacy, data integrity, accessibility, reliability), note it in the PR, or on the Issue if there is no PR, with enough evidence to act on. Fix it if it is directly related. Otherwise leave it recorded and do not expand into unrelated work. Do not drop findings silently.
- **Review is an activity, not an office.** When the risk warrants it, Aaron may ask Admin or a separately commissioned agent to review a PR for material problems: correctness, security, data integrity, regressions, unnecessary complexity. Material defects block a merge. Cosmetic or speculative suggestions do not. No agent may present its own work as independently reviewed. Review-status labels (`review: …`) are optional, and nothing depends on them.

<a id="2c-protected-merge-authorization-and-coordination"></a>

## 5. Merging and release

**The controls GitHub actually enforces on `main`** (read December 2, 2026; check again if in doubt):

- Four required checks: `Build reader application`, `Verify Sanity Studio`, `Build and verify R06 release artifact` and `Reader browser suites (Chromium)`.
- Branches must be up to date with `main` before merging.
- All review conversations must be resolved.
- The rules apply to admins too. Force-push and deletion are blocked.
- Zero required approving reviews, and there is no CODEOWNERS file.

**The merge path.** When the required checks pass and Aaron is satisfied, Aaron merges the PR in GitHub. Nothing else is needed. If the branch is behind `main`, the engineer may update it and fix failures. CI runs may be started, rerun or cancelled freely. Record failures honestly.

All agents and Aaron currently post from one shared GitHub account, so a GitHub approval cannot prove independent review. Aaron's merge is the acceptance act.

**Batch coordinator.** The Copper Turnstile batch coordinator is optional tooling. It is never needed for an ordinary merge. Its code still expects the structured review comment format it was built around; see its [runbook](testing/merge-queue-integration.md). Changing it is separate CI work ([#202](https://github.com/Bibleberry/Bibleberry/issues/202)).

**Release.** Production deployment, production publishing and any live-service write need Aaron's explicit authorization for that operation. Merged is not released.

## 6. Safety and scope

- Never commit credentials, tokens, private keys, private manuscripts or reader data. This repository is **public**, so sanitize logs, screenshots and findings before posting them.
- Do not disable or weaken security controls, authorization or access checks to get a build green. Do not bypass branch protection or required checks.
- Do not invent Scripture, teaching, theological content, editorial approvals, external URLs or production data. Generated test content must be labeled as test content.
- Explain any new dependency. Flag authentication, row-level security, privacy, migration, recovery, cost and data-loss implications.
- Keep the established boundaries: reader app, Sanity Studio and CMS, release gateway, development-only tools, accounts. The legacy `src/App.tsx` shell is frozen to bug fixes; land reader work in `src/readerShell/`.
- Stay within the commission's outcome. Leave unrelated areas alone.
- Do not turn a ministry production practice into application enforcement unless the application genuinely needs it. See the [Scripture-source lesson](ai-operations/admin-memory.md#lessons).

<a id="0-project-context-and-continuity-between-ai-sessions"></a>

## 7. Sources of truth

- **Intended behavior:** the [approved reader specification](product/2026-11-08-approved-reader-experience-and-month-screen.md) and the [CMS architecture](architecture/content-management-and-publishing.md), as amended by recorded owner decisions. The December 1 consolidation decisions on [Golden Harvest #504](https://github.com/Bibleberry/Bibleberry/issues/504) supersede older editorial-approval and Scripture-rights machinery.
- **Sequence and dependencies:** the [roadmap](product/application-development-roadmap.md).
- **What exists:** accepted code on `main`, plus the Issues and PRs that delivered it.
- **Where things stand:** [current status](project/current-status.md), which gives orientation and is not live proof. Check live state at the point of action.
- Dated documents, handoffs and status snapshots are history. Older documents that assign work to Dev, Review, Research, Librarian, Planning or "Checks & Merge" are historical: read those roles as Aaron, or the agent he commissions.

## 8. Handing back

End a commission with a short report:

- what changed, and the PR link,
- branch and pushed HEAD,
- tests actually run and their results, and the CI state,
- what remains, known limitations and material findings,
- any decision Aaron needs to make.

Link evidence rather than copying it.
