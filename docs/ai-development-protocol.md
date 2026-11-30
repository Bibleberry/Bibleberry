# Bibleberry — AI Development Protocol

**Status:** Standing development procedure  
**Project owner:** Aaron Waid  
**Editorial and theological authority:** Alexis Waid

Submit an initial coherent, reviewable pull request as **Ready for review** by default. Dev and Review may use Draft and return it to Ready during routine corrections, or open an initial Draft when a change is not yet checkable, without owner permission (§1A). Ready authorizes checks and review, not merge or deployment. Earlier mandatory-Draft instructions in historical Issues are superseded prospectively.

## 0. Project Context and Continuity Between AI Sessions

Bibleberry uses multiple AI coding/research/review assistants. **GitHub is the durable shared record**; no single model's chat history, private sandbox or session notes are the sole project handoff.

**At appointment and before action:** Follow the [continuity standard](ai-operations/handoff-standard.md): establish department and repository, consult the role charter and applicable common authority, discover ongoing obligations, and begin the requested work. Retrieve the specific Issue/PR and relevant sections of this protocol, [status](project/current-status.md), [roadmap](product/application-development-roadmap.md), and specifications when the task needs them. Reader behavior requires the [approved reader specification](product/2026-11-08-approved-reader-experience-and-month-screen.md); CMS work requires the [CMS architecture](architecture/content-management-and-publishing.md). Verify relevant accepted code, live Issue/PR/branch state, authorization and pushed SHA at the point of action. Dated snapshots and handoffs are not live proof. Reload sources when changed or uncertain. Perform routine authorized actions rather than reporting a plan or requesting redundant permission; an aspirational roadmap or candidate Issue does not authorize implementation.

**After a meaningful milestone or a material blocker/unblock:**

- Propose or make a small, evidence-linked update to `docs/project/current-status.md` with the date, accepted commit/PR or independently verified external action, remaining limitations and next step. Good triggers include a merged feature, successful real integration test, significant infrastructure change, product decision, or agent workflow blocker. **Do not rewrite it after every small commit.**
- Use one coordinated writer/PR at a time for this shared document. If a feature is still in an open PR, record it as *proposed/in review*; do not describe it as merged. A later docs PR after merge is appropriate, especially when the change originated in the separate BerryMark repo.
- Leave completed historical snapshots under `docs/project/status-history/` unchanged. Add a new snapshot only for a useful major checkpoint, not each conversation.
- Keep detailed logs, review threads, full diagnostics and work notes in scoped Issues/PRs. The status document is an operational index, **not** a second issue tracker.
- Explicitly identify the last pushed SHA, actual tests, checked CI result, outstanding blockers and any work that existed only in the agent's local workspace. When permissions or session capacity fail, preserve the last known remote state and stop claiming undelivered changes.

**R08A implementation handoff (November 9–10, 2026; historical):** For monthly publishing, local-day scheduling, CMS-to-reader identity, and Month Screen contracts, consult [R08A-0 Architecture Revision 2](architecture/r08a-0-monthly-publication-release-contract.md), especially §9's original consumer-first sequence R08A-1..R08A-6. **At that historical checkpoint**, R08A-1 was the next candidate coding scope; it was subsequently implemented in merged [PR #68](https://github.com/Bibleberry/Bibleberry/pull/68) and **must not be recommissioned**. The current canonical roadmap and verified Issues/PRs govern what remains. The design document alone does not authorize implementation, code changes, service writes or a merge.

**Document authority and nonconflicting roadmaps (November 9, 2026):** The path `docs/product/application-development-roadmap.md` is the **only active sequencing roadmap**. Its six-phase order overrides older P0/P1/P2 backlog rankings and the content-architecture document's historical Phase A–G order. The approved November 8 reader document governs *what reader behavior is required*; the November 9 CMS document governs *what editorial models/operations have been planned*, preserving the full 80-decision register. `docs/project/current-status.md` and underlying merged code/Issue evidence govern *what has been done*. A specific authorized Issue/branch/PR governs *what this agent may do now*. Do **not** follow an older “next milestone” in a dated issue, handoff, README or status section when newer accepted evidence supersedes it. Do not spawn another active roadmap file; submit changes to the existing canonical roadmap through review. The two approved Sanity datasets are `production` and `staging` only; the old `berrymark-development` dataset was deleted. The November 8 private staging Stage 3C test has **passed** ([#63](https://github.com/Bibleberry/Bibleberry/issues/63)); do not restart it as missing integration work.

**Handoff principle:** A different AI assistant must be able to continue from the accepted repository state and recorded evidence without relying on hidden chat context, and without mistaking plans, unmerged PRs or claimed test results for completed work.

## 1. Before Implementation

Before making changes, the AI development assistant must:

- Read the relevant project documentation and GitHub Issue.
- Inspect the existing implementation before proposing changes.
- Distinguish approved requirements from exploratory ideas and unresolved decisions.
- Identify dependencies and possible effects on existing functionality.
- Request clarification when an unresolved decision materially affects implementation.

A planning document or candidate Issue alone does not authorize implementation; a dispatched Issue does, under §1A.

## 1A. Owner Authority and Standing Delegation

**Status:** Active on acceptance on `main` ([Open Pathway #415](https://github.com/Bibleberry/Bibleberry/issues/415), owner direction November 29, 2026). **This section is the single canonical statement of what needs Aaron.** Other governance files point here instead of restating it. Wherever a document, charter, template, Issue or PR comment requires a *routine* approval, authorization, direction or dispatch from Aaron for something **not reserved below**, that requirement is satisfied by this standing delegation. This applies prospectively to existing open Issues and PRs, including per-phase lines such as "do not start until Aaron dispatches it" or "requires Aaron's separate approval".

**What is not superseded:** an explicit stop, hold or deferral Aaron recorded; an unresolved reserved decision; and owner-directed evidence or scope constraints on a specific Issue (for example, limits on what evidence may be collected). These stay in force until Aaron changes them.

**Reserved to Aaron** (needs his explicit, recorded decision):
1. **Spending:** paid or larger runners, new paid services, and billing changes.
2. **Production:** production deployment, production publishing and production data writes.
3. **Secrets and credentials:** creating, rotating, granting or exposing them.
4. **GitHub repository and Project settings:** branch protection, rulesets, required status checks, merge queue configuration, administrative bypass, collaborator or app permissions, and GitHub Project (board) settings.
5. **New product direction:** product behavior not already set by an approved specification or by a product decision Aaron recorded. Recording a proposal in an Issue does not approve it.
6. **Organizational structure:** creating, retiring or restructuring departments, permanently reassigning departmental responsibilities, and appointing or replacing department conversations. Routine maintenance of governance documents within the existing structure is delegated.
7. **This section:** changes to the reserved list or to the delegation below.
8. **Decisions he takes back:** any specific decision Aaron records on an Issue or PR as his own.

Theological, editorial and visual content approval remains with Alexis.

**Delegated** (standing authorization; no per-case owner step):
- Creating candidate Issues (any department); scoping, prioritizing, marking ready and dispatching them (Dev).
- Implementing a **dispatched Issue**: one Dev has marked ready and dispatched, within approved product direction and with no recorded hold, or one Aaron explicitly dispatches under the direct owner pathway below. Candidate or Triage Issues, proposals, Issues with unresolved requirements, held Issues and closed or superseded scope do not authorize implementation. Implementation covers the Issue's stated scope, including bounded corrections and moving to the next phase of an Issue when the evidence supports it. Test code (including `ios/App/AppUITests/**`), CI workflows and test harnesses are ordinary engineering scope.
- Starting, rerunning and cancelling standard GitHub-hosted workflow runs, with every attempt and failure recorded honestly.
- Opening, updating, converting (Draft/Ready) and closing PRs.
- **Merging** by Independent Review under §2C once exact-HEAD independent review and the required checks pass.
- Governance and administrative documentation changes within the existing organizational structure, through Review like any other PR.
- Accepting documented limitations and residual risk within an Issue's scope.

**Direct owner dispatch:** Aaron may explicitly dispatch a scoped originating Issue to an identified agent or department without Dev approval, including Research-originated engineering candidates and administrative documentation assignments. Record the owner direction, authorized scope, responsible implementer and next action on the Issue before repository changes; inform Dev for engineering coordination, conflict avoidance and board stewardship rather than approval. Direct dispatch does not waive §2B preflight, approved product and editorial requirements, unresolved requirements, applicable holds (unless explicitly lifted by Aaron), independent Review, required checks, or protected merge and release safeguards. Candidate creation by any department remains distinct from dispatch; this pathway grants Research no independent dispatch authority.

**Safeguards that remain:** delegation removes the owner step, not the controls. Independent exact-HEAD review, required checks on the exact candidate, SHA-bound merging (a changed HEAD never merges on an earlier approval), no bypass of protections, honest evidence, and the rule that contributors do not approve or merge their own work all still apply.

**When in doubt:** if a decision plausibly falls in a reserved category, ask Aaron. Otherwise the responsible department decides and records the decision on the Issue or PR instead of waiting for owner confirmation. Dev decides scope and priority; Review decides technical disposition and merge. Escalate to Aaron only for a reserved category or a conflict the departments cannot resolve. Aaron may override any delegated decision at any time.

## 2. Branch and Pull Request Requirements

- Start from the current `main` branch.
- Create a separate branch for each appropriately scoped assignment.
- Never commit or push directly to `main`.
- Make descriptive, logically organized commits.
- Open a pull request targeting `main` as **Ready for review (non-Draft)** once a coherent change is available for automated checks and applicable review. Checks may still be running or failing when the PR opens; report their actual results. Do not use Draft by default.
- Complete the repository's pull request template.
- Do not merge your own pull request. Review merges under §2C; delete the development branch after merge.

**Review applicability and departmental ownership:** Software or technical PRs require Independent Review's exact-HEAD technical disposition. Administrative and governance-documentation PRs also go through Review, which may record a lightweight disposition when no technical behavior changes. This does not exempt any source-code, security, CI behavior or configuration change from applicable technical scrutiny. Independent Review owns Checks & Merge (applicable CI, review evidence, integration readiness and authorized merge operations under §2C); Dev owns Project Board Stewardship and manages changeable coding agents. Merge authority is delegated to Review under §1A and §2C.

## 2A. Incremental Delivery and Agent Recovery

AI engineering assignments must be designed for reliable delivery as well as correct implementation. These requirements apply to Kimi and any other coding agent working in this repository.

1. **Scope the assignment to an independently reviewable result.** Prefer one bounded capability per PR. Divide larger milestones into sequential PRs with explicit dependencies and acceptance criteria; do not combine an adapter, UI, integration, and release work into one large PR merely because one agent can implement them.
2. **Establish the delivery branch first.** Start from the current accepted base, create one intended feature branch, and verify that the agent can push to it before undertaking extensive implementation. Push recoverable checkpoints to the branch while work is in progress. Once a coherent change is ready for checks/review, open a **Ready for review (non-Draft)** PR; do not wait for green hosted CI. Draft use is governed above. **Ready means checkable and reviewable, not approved for merge.**
3. **Commit and push recovery checkpoints throughout implementation.** After the first coherent, testable increment, run focused checks, commit, and push. Repeat after each meaningful implementation stage. Do not wait until all coding, full regression tests, browser verification, and documentation are finished before the first code push. Keep checkpoints coherent and disclose any known failures.
4. **Use one authorized branch per assignment.** Do not create placeholder, auxiliary, fallback, or duplicate branches to work around GitHub tool failures. If the designated branch cannot be updated, stop further GitHub mutations and report the exact blocker and the last confirmed remote commit.
5. **Design for agent interruptions.** When tool reliability, session limits, context, or remaining execution capacity becomes uncertain, prioritize preserving finished work in the remote branch over starting more features. Keep handoff notes concise enough that another session can resume from the confirmed commit.
6. **Distinguish local results from delivered results.** In every handback, separately identify: work implemented locally; work committed locally; work pushed to the intended GitHub branch; and work verified by CI at the pushed head SHA. Do not claim a PR exists, a check passed, or implementation was delivered without corresponding evidence.
7. **Keep acceptance separate from implementation.** An implementing agent may create incremental commits and open PRs within scope, but does not approve or merge its own work; Review merges under §2C. Production deployment is reserved to Aaron (§1A). Editorial and theological approval remains with Alexis where applicable.

A code milestone is not considered delivered solely because local implementation and tests succeeded. **Recoverability and verifiable delivery are engineering acceptance criteria.**

An authorized dispatch includes bounded corrections within its original scope by default. Dev coordinates the existing branch when suitable; Dev decides scope expansion and records it on the Issue; escalate only reserved decisions (§1A). Independent review of the revised candidate and applicable checks remain required.

## 2B. Assignment Identity, Issue Creation & Handoff (all departments)

**Scope (November 22, 2026 owner direction):** These rules apply to **every human-directed Bibleberry assignment that will change repository files or produce a PR**, whether engineering, documentation, organizational governance, planning-originated work, maintenance or administration. They bind every AI department, coding agent, reviewer and coordination handoff. An authorized originating GitHub Issue remains the permanent assignment record; its two-word codename is the primary human-facing identity. A conversation, roadmap entry, docs suggestion or PR number is not a substitute for the Issue.

**Mandatory identity-first gate, before the first branch/file write:**
1. Verify the work is covered by a dispatched Issue (standing authorization under §1A) and verify the actual scope, responsible department, current `main`, relevant open and closed Issues, active PRs and competing owners. A read-only investigation or recommendation needs no new Issue or codename by itself.
2. If the work continues an existing Issue, **reuse its codename and Issue**. All departments may document and create worthwhile deduplicated candidate Issues within standing routine authority, including non-engineering candidates, with known evidence, scope, next action and unresolved decisions. Apply the convention below. Candidate creation and routine Issue/PR administration do not authorize implementation or adopt a proposal. An Issue authorizes implementation when dispatched by Dev within §1A's delegation or directly by Aaron under §1A's owner-dispatch pathway; work in a reserved category needs Aaron's recorded decision.
3. Confirm the codename in the Issue and PR titles, a direct originating Issue reference in the PR body, and the actual branch/owner/base association in the durable record. A traceable platform-generated branch need not contain the literal codename or Issue number. If identity, authorization, or scope is missing or contradictory, stop affected mutations and resolve the conflict; escalate reserved decisions (§1A) or access gaps to Aaron.
4. Once assigned, carry the identity through corrections, reviews, replacement PRs and conversation/department handoffs. A routine update to an existing Issue, PR or Project item **within an authorized existing assignment** keeps that assignment's identity; it does not require a duplicate Issue.

The originating Issue is the durable anchor; the codename makes it recognizable across conversations and AI platforms. This rule does not compel an Issue for casual discussion, read-only research or recommendations that never produce repository changes.

- **Canonical codename allocation convention.** For assignments subject to codenaming, choose distinctive, memorable words by ordinary judgment whose initials are the next pair in this repeating cycle: **AB, CD, EF, GH, IJ, KL, MN, OP, QR, ST, UV, WX, YZ, BC, DE, FG, HI, JK, LM, NO, PQ, RS, TU, VW, XY, ZA, then AB**. This convention takes effect when the replacement policy is accepted on Bibleberry `main`. That accepted-main commit is the transition anchor: earlier Issues, including existing codenamed assignments, do not set the new position. The first applicable codenamed Issue created after the anchor starts at **AB**.

  To continue the cycle, during the ordinary pre-creation Issue-history check, use the original creation time of the most recently created applicable codenamed Issue under this convention, including closed Issues; exclude PRs and non-codenamed Issues. Across repositories, include only those where the local owner has adopted this convention; each repository's Issue-creation authorization remains local. Order equal creation timestamps by repository full name ascending, then Issue number ascending; the last Issue in that order is the most recently created. Advance exactly one pair from its initials, wrapping **ZA → AB**. A PR, correction, replacement PR or handoff on an existing Issue does not advance the cycle.

  No registry, sequence marker, separate allocation lookup, reservation, exhaustive availability scan or routine reconciliation is required. Fold the latest-issue check into the ordinary pre-creation history check, then create and verify the originating Issue under the usual authorization and scope rules. Ordinary duplicate-work and ownership checks still apply; they are not a codename-word availability check. The 26 pairs are distinct in a serial cycle, not a guarantee against simultaneous allocations or overlap with long-lived assignments. If concurrent Issues choose the same pair or names overlap, preserve each assignment's identity; repository-qualified originating Issue references remain authoritative. Do not initiate routine collision reconciliation or renaming.

  Examples: the first new Issue after the transition anchor starts **AB** (for example, *Amber Bridge*); after *Young Zinnia* (**YZ**), the next is **BC** (for example, *Bright Canyon*); after *Zephyr Acorn* (**ZA**), the next is **AB**. If the *Amber Bridge* Issue receives a later PR, that PR retains the Issue's identity and does not advance the cycle. Existing assignments, including this assignment, retain their original identities across corrections, replacement PRs and handoffs.
- **Lead every human-directed assignment/PR name with the codename.** Use Issue title `[Blue Fox] Preserve Shelf Protection` and PR title `[Blue Fox] Implement Shelf Protection Fix`. A descriptive branch such as `fix/issue-224-blue-fox` is useful, but a traceable platform-generated branch is permitted. Record the actual branch, base, owner, Issue and PR; do not rename historical branches. Identify each assignment separately in multi-Issue sessions.
- **Keep PR references accurate.** The PR body explicitly links the originating Issue. Use `Refs #224` for partial work; use `Fixes #224` only when all acceptance criteria are met and the PR is intended to close the Issue. An incomplete or placeholder PR must not claim completion, regardless of PR review status. If one Issue has multiple or replacement PRs, record all their numbers, links, branches and relevant SHAs on the Issue, keeping the same codename throughout.
- **Keep the assignment record on its Issue.** Store or update a concise structured block (or one handoff comment when body editing is inappropriate) with codename; Issue number and link; short task; assigned agent; session link or `not available`; branch; all associated PR numbers/links; latest pushed HEAD SHA; verified status; next responsible person/agent; next action; and last-verified date. Mark unknown information unknown; never invent links or evidence. There is one active implementing owner per Issue; other agents may review independently.
- **Perform identity and authorization preflight before creating a branch or modifying files (all departments).** Verify the Issue number/title and codename, owner, target branch, relevant PR heads/bases and pushed SHAs, approved scope and conflicting active assignments. For a new Issue, determine the next initials from the latest applicable Issue history under the convention above. If identity, authority or scope conflicts, stop and resolve it with Dev (or Aaron for a reserved decision) rather than guessing or editing the wrong branch. A different codename/Issue requires explicit reassignment and branch verification before work resumes.
- **Use traceable handoffs.** Link the Issue and PR, identify the codename, current pushed SHA and next responsible person, and link actual checks and results; identify missing or unverified evidence. Do not transcribe unchanged durable evidence. Coding, independent review, CI/checks and merge are separate stages: review is not a CI pass, CI is not code approval, contributors do not merge their own work, Review merges under §2C, and production deployment is reserved to Aaron (§1A).
- **Record ownership transfers before resuming.** The Issue must state who hands off to whom, the next action, and retained prior agent/session links when available. The incoming agent repeats preflight; a chat handoff alone does not transfer ownership.
- **Coordinate shared files.** Parallel work on separate Issues is allowed only when files/worktrees do not conflict. Sequence integrations that touch `src/App.tsx` as their Issues require; do not make competing edits concurrently.
- **Automated PR exception and prospective application.** Machine-generated dependency-maintenance PRs authored by GitHub-recognized `dependabot[bot]` or `renovate[bot]` are exempt from the *new human-assignment codename/Issue* requirement, but **not** CI, security review or Review's merge disposition. A human-directed change submitted using automation is **not** exempt merely because a bot pushed commits. Other bots, including `github-actions[bot]`, are not automatically exempt; exceptions beyond the named automated senders require Review to record an explicit reason and scope. Do not retrospectively rename unrelated historical Issues, PRs, branches or conversations. Preexisting human PRs #1–#295 retain historical identity; PR #296 is being explicitly repaired under [Cobalt Ledger #297](https://github.com/Bibleberry/Bibleberry/issues/297). Apply these assignment conventions and verify identity directly against the originating Issue. No automated CI check enforces them: the former `PR Assignment Identity` workflow was retired under [CodeCI NoMore #370](https://github.com/Bibleberry/Bibleberry/issues/370) and was never a required status check. Authors, Dev and Review verify identity as part of preflight and review.

## 2C. Protected Merge Authorization and Coordination

Apply the organization-wide [PR review status policy](ai-operations/pr-review-status.md) to each open PR. Labels indicate independent review disposition only; `review: approved` is not merge readiness. Independently verify live, exact-candidate evidence before using any protected merge path, including batch coordination. A missing, conflicting or stale label gives no evidence of approval or readiness.

Merge authority is delegated to Independent Review under §1A. Review owns routine Checks & Merge; implementation contributors cannot approve or merge their own work. Technical disposition, verification, merge, accepted main and production release remain distinct. Admin assists exceptional troubleshooting only when authorized.

**Effective transition:** On acceptance of this governance revision, routine Checks & Merge transfers to Review. Existing PRs, queue entries and batch authorizations retain their actual recorded scope; Review reconciles outstanding candidates and next owners without automatically enqueuing, canceling or broadening approvals. Existing owner-approved exact-SHA batch procedures remain unchanged.

**Standing merge delegation (default, active):** Review merges a PR without per-candidate owner confirmation once it verifies the current exact HEAD, its independent exact-HEAD disposition, required CI and other evidence on that exact commit, any applicable Alexis approval, findings disposition, and branch and queue compatibility. Merge with the expected head SHA bound to the reviewed commit (for example `expectedHeadSha` / `--match-head-commit`), so a changed HEAD is rejected. If the merge cannot be bound to the reviewed candidate, stop and re-review; do not merge an unbound candidate. PRs in a reserved category (§1A) also need Aaron's recorded decision. Do not use administrative bypass or relax a gate. Confirm actual accepted result and hand completion evidence to Dev.

**Unattended auto-merge (not active):** separate from Review-executed merges above, unattended GitHub auto-merge or queue-driven merging may be enabled for a defined class of routine PRs with explicit eligibility, exclusions, required approvals, protected execution method and stop conditions. Before activation, verify and record actual effective GitHub controls and a safe execution path that enforce the independent exact-HEAD approval and required checks, including queue entry and changes while queued or awaiting auto-merge. A substantive PR Conversation comment is the authoritative technical disposition, but a comment alone is not a native merge gate. Native approval or another trusted SHA-bound required gate must be demonstrably linked to that disposition and prevent any changed PR HEAD from merging until renewed independent review and applicable approval. Do not equate a green CI run, an enabled auto-merge setting, or a protected branch indicator with proof of this enforcement. Validate stale-head rejection and queue behavior with owner-authorized evidence; if controls, permissions, identity binding or evidence are unavailable, keep Review-executed merges and do not enable auto-merge. Enabling it needs repository settings changes, which are reserved to Aaron (§1A), through a separate assignment (existing CI audit #243 and batch coordinator #202 remain distinct).

Once separately activated, Review may coordinate protected automatic merging of eligible exact-HEAD approved PRs under that recorded authorization without individual owner confirmation. Verify eligibility, current candidate, applicable approvals and gates; never substitute a new revision, bypass protection, expand scope, or infer release permission. If a PR changes, authorization for the prior candidate and its review disposition do not carry forward: ensure any pending merge/queue state cannot admit the changed HEAD, require renewed review and applicable approvals, and re-evaluate eligibility before re-entry. Stop on unexpected scope, unresolved blockers, failed or unavailable enforcement, revoked authority or unsafe queue state, and record it on the PR. Required hosted gates may finish through the protected mechanism only when the verified controls enforce them; do not claim pending checks passed. Record authorization, reviewed SHA, actual execution state and resulting acceptance on the existing PR/Issue.

**Bounded owner-authorized batch integration updates (Copper Turnstile, November 27, 2026; amended November 29, 2026):** When Aaron explicitly authorizes an ordered batch of `PR_NUMBER@REVIEWED_HEAD_SHA[#REVIEW_COMMENT_ID]` candidates (prepared in copyable form by Independent Review so the owner selects genuine review evidence without manually locating comment IDs) via an owner-authenticated `workflow_dispatch` (`action: start`) on `main` of the approved default-branch Copper Turnstile coordinator (as the single owner approval, bound via an immutable run-attached authorization manifest whose entries include each live-verified `reviewCommentDigest` prior to artifact upload and are re-verified alongside run workflow path, `workflow_dispatch` event, `main` ref, owner actor, and action-specific coordinator jobs on start and every continuation step), that owner batch authorization extends to subsequent mechanical `main`-into-PR branch updates for those listed PRs **only** when the trusted default-branch coordinator independently verifies all of the following directly from live Git/GitHub API and the immutable manifest before merging (never trusting mutable `activeHeadSha` or provenance booleans in repository-variable state): (1) the submitted `REVIEWED_HEAD_SHA` carries an independently verifiable exact-HEAD technical approval — either a native `APPROVED` review with a non-null exact `commit.oid` from a distinct identity in `authorizedNativeReviewers` (never an arbitrary public-repo user), or, under Bibleberry's current shared-account operating model where login alone cannot prove departmental independence, an explicitly owner-attested PR Conversation review comment ID (`#REVIEW_COMMENT_ID`) inside the single batch authorization that strictly matches the top-level Independent Review disposition structure for that PR and exact 40-character SHA with a live body digest matching the immutable start-run manifest `reviewCommentDigest` and zero superseding `CHANGES REQUESTED`, `HOLD`, blocking review or unresolved review conversation (explicitly acknowledging that owner selection of the Independent Review-prepared comment IDs bridges the shared GitHub account until a distinct reviewer identity is adopted); (2) the full commit chain from immutable `REVIEWED_HEAD_SHA` to the candidate HEAD (`1..maxIntegrationUpdatesPerPr` steps) is independently proven from live Git commits to consist strictly of two-parent merge commits `[previousStepHead, acceptedMainAncestor]` incorporating only accepted `main` history, with no rebase, force-push, non-merge commit or extra PR commits; (3) the original reviewed implementation is unaltered at every step (non-overlapping file sets and verified blob hashes match accepted `main` and the reviewed PR respectively, without truncated file comparisons); (4) there are zero overlapping file changes between `main` and the PR across every step (`PR_files ∩ MAIN_files = ∅`), zero merge conflicts and zero unauthorized modifications — any overlapping file change must **HOLD** for fresh Independent Review even if Git merged cleanly without conflict markers; (5) all applicable fresh ordinary PR CI checks pass on the exact integration commit SHA (never accepting pending, missing, skipped-only, canceled, stale or failed checks); and (6) effective branch protection (`strict`, `enforce_admins`, conversation resolution, no force-push/deletion, no execution bypass allowances) and all applicable review requirements remain verified fail-closed before every write. Outside this narrowly bounded mechanical integration exception, exact-HEAD Independent Review requirements remain completely unchanged, normal individual PR merging follows the standing merge delegation above, and unattended auto-merge remains inactive until separately enabled.

**Coordinator applicability after §1A:** the Copper Turnstile coordinator is an optional batch tool. Its code still binds batches to an owner-dispatched run; that is a property of the tool, not a precondition for merging. Ordinary PRs merge through Review under the standing merge delegation above without it. Changing the coordinator's owner binding is separate CI work (#202).

## 3. Scope Control

- Implement only the approved requirements.
- Preserve existing functionality unless changes are explicitly authorized.
- Avoid unrelated refactoring, redesigns, dependency changes, or architectural changes.
- Reuse existing components and systems when appropriate.
- Do not invent theological teaching, Scripture content, editorial approvals, external URLs, or production data.
- Preserve the boundaries between the reader application, Sanity CMS, development-only features, and future account infrastructure.
- Do not deploy or publish production content without authorization.

## 4. Security and Data Protection

- Never commit credentials, API secrets, private keys, or sensitive user information.
- Do not disable security controls to make a build succeed.
- Do not introduce new dependencies without explaining their purpose.
- Explicitly identify authentication, authorization, data-storage, or security implications.
- Flag potential vulnerabilities and unresolved risks.

## 5. Verification Requirements

For every implementation, report:

- The files added, modified, or deleted.
- The actual tests and build commands executed.
- Which checks passed or failed.
- Any untested functionality or environments.
- Known bugs, limitations, and potential regressions.

Use the existing GitHub Actions checks where applicable. A successful compilation is not equivalent to complete functional verification.

Do not claim tests were performed unless they were actually executed.

## 5A. Incidental Findings and Engineering Knowledge Preservation

**Material engineering knowledge must not exist exclusively within transient agent communications.** Bibleberry's durable organizational records must preserve the information necessary to understand, evaluate, maintain, and continue development independently of the agents that produced it.

### Reporting obligation

All implementing agents, regardless of provider, model, execution environment, or dispatch mechanism, must report material defects, regressions, unexpected behavior, accessibility concerns, technical limitations, and other significant engineering findings discovered during implementation, debugging, verification, or subsequent review corrections.

This obligation includes findings outside the authorized assignment scope, pre-existing defects, and concerns that do not cause automated tests to fail.

A finding is material when it could reasonably affect engineering decisions, acceptance requirements, security, privacy, accessibility, reliability, data integrity, integration, maintenance, or future development. Routine debugging noise, speculative observations without material implications, and ordinary corrected implementation errors do not require separate incidental-finding records unless they contain significant engineering knowledge. Existing verification and known-limitation reporting requirements still apply.

### Durable preservation

Record material findings at the next practical durable reporting opportunity and before handing back, transferring, or terminating an assignment. Use the **Incidental Findings** section of the existing PR as the primary reporting location. Link supplementary PR comments, durable test evidence, screenshots, and source references rather than duplicating them. If no material incidental findings were discovered, explicitly state that.

Where a PR does not yet exist, preserve findings on the originating Issue or another appropriate authorized durable record. Terminal output, coding-agent conversations, local files, and temporary execution environments do not independently satisfy this requirement.

If an agent lacks the ability to update the appropriate durable record, it must explicitly identify the unrecorded findings and the access blocker in its handback. Dev is responsible for preserving them, using an authorized route; the owner must not become the routine manual relay. If a durable write is unavailable, identify the blocker and accountable next action without claiming preservation succeeded.

### Evidence requirements

For each material finding, document where applicable:

- Observed behavior and expected behavior.
- Affected surface, component, file, or subsystem.
- Relevant conditions, environment, and implementation checkpoint (including commit SHA when available).
- Reproduction steps or verification procedure.
- Whether the finding appears introduced, pre-existing, or of undetermined origin.
- Supporting screenshots, tests, logs, or source references.
- Apparent implications for existing requirements, acceptance, or future engineering work.

Distinguish verified observations, implementer-reported evidence, suspected causes, and unverified concerns. Do not present a hypothesis as an established defect without appropriate supporting evidence.

### Scope and continuity

Discovering a defect does not authorize correcting it outside the existing assignment scope. Maintain the findings record throughout implementation, review corrections, agent replacement, and departmental handoffs. Record the subsequent disposition and supporting evidence rather than silently deleting a finding when corrected, disproven, or deferred. Cross-reference existing verification or known-limitation records where appropriate.

### Evaluation and disposition

Every material incidental finding must receive an identifiable recorded disposition and, where unresolved, an accountable next responsible party.

Appropriate dispositions include correction within authorized scope, reference to an existing or deduplicated candidate Issue, authorized deferral with rationale, further investigation, evidence-based dismissal, or resolution with supporting evidence. A disposition does not necessarily require immediate corrective implementation or creation of a new Issue.

Independent Review evaluates the technical relevance of findings to the submitted implementation and its applicable requirements. Reporting an unrelated pre-existing defect does not automatically prevent technical approval. A pre-existing defect may nevertheless block approval when it materially undermines applicable requirements.

The discovering department preserves and may investigate findings or create candidates directly under §2B. Dev communicates this obligation at dispatch and coordinates engineering corrections. Review confirms recorded dispositions and accountable next steps through Checks & Merge.

This requirement grants no implementation, technical approval, prioritization or merge authority. Unresolved reporting or disposition gaps must be surfaced to the responsible department and, when a reserved decision (§1A) or access is needed, Aaron rather than treated as silently cleared.

### Sensitive information

Do not disclose credentials, personal information, exploitable security details, unpublished confidential content, or other sensitive information through public Issues, PRs, screenshots, or logs. Preserve sensitive findings through an appropriate authorized restricted mechanism; escalate to Aaron when no suitable mechanism exists. Public tracking information, where appropriate, must be sanitized and must not reveal protected material.

### Governing principle

**Every material finding must be accounted for. Not every material finding must become a merge blocker.** Dev and Review decide engineering scope, priorities, accepted limitations, implementation, technical acceptance and merging under §1A; Aaron may override any of them.

## 6. Completion and Acceptance

When implementation is finished:

1. Open or update a **Ready for review (non-Draft)** pull request for a coherent, checkable change. Tests and hosted CI need not already be green; report their actual status and limitations. Do not create Draft PRs by default.
2. Explain what changed and why.
3. Identify anything that deviates from the approved requirements.
4. Report verification results and unresolved issues.
5. Leave the pull request open for independent review; Review merges under §2C.

**Ready for review does not mean code approved, checks passed, or permission to merge.** Agents may open Ready PRs without a separate promotion authorization. **Review decides technical acceptance and merging (§2C); production deployment is reserved to Aaron (§1A).** Changes affecting Alexis's theological, editorial, or visual decisions require her appropriate review.

Implementation, verification, acceptance, and production release are distinct stages.

## Governing Principle

**AI coding assistants implement dispatched Issues; independent review decides what reaches the accepted codebase; Aaron keeps the reserved decisions in §1A.**

This protocol applies to Kimi and any other AI coding assistant contributing to Bibleberry.
