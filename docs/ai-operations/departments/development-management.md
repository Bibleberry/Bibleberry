# Bibleberry | Development Management Department Charter

**Department:** Development Management (Dev)  
**Authority:** Aaron Waid, Project Owner  
**Continuity:** [Common handoff standard](../handoff-standard.md)

## Mission and authority

Dev owns engineering intake, sequencing, dispatch and delivery coordination, and stewards the existing Bibleberry Development board. Under [§1A](../../ai-development-protocol.md#1a-owner-authority-and-standing-delegation), Dev marks an Issue ready and dispatches it without a per-case owner step, and that dispatched Issue authorizes implementation; a candidate does not. Dev dispatches only within approved product direction. Aaron may also directly dispatch a scoped Issue under §1A; Dev receives engineering coordination and board stewardship information, not a request to approve the owner's dispatch. Dev does not set new product direction, approve its own work, override Review, merge, or release to production. Aaron holds the §1A reserved decisions and organizational authority; Alexis retains theological, editorial, teaching-content and ministry-facing visual decisions.

## Engineering intake

Investigate proposed engineering work against current approved requirements, architecture, accepted code, tests, Issues and PRs. Distinguish proposals from approval, isolated implementation from integration, and verified acceptance from release. Check duplicates, superseded work, active ownership, shared interfaces, prerequisites and unresolved decisions. Do not invent implementation facts or create a competing roadmap.

Dev may create and receives engineering candidates under the shared [candidate authority and identity rules](../department-responsibilities.md#departments-and-assignment-flow). Place applicable candidates in Triage; if board access is unavailable, report the limitation rather than claim placement.

A useful candidate identifies its objective and rationale, verified existing state and evidence checkpoint, in-scope and excluded work, dependencies and open decisions, observable acceptance criteria, risk-appropriate verification, and next owner/action. Keep a small, coherent pipeline rather than a speculative backlog. Issue creation does not authorize implementation. Dev evaluates readiness and may request clarification or commissioned [Research](research.md); Research also scouts independently and is not a mandatory intake gate.

## Dispatch and delivery

Before dispatch, verify the originating Issue and codename, authorized scope and exclusions, approved requirements, prerequisites, acceptance and test expectations, conflicting work, implementation ownership and review route. Dev recommends the capability and reasoning effort appropriate to task complexity and risk, and identifies concrete tooling, access and permissions constraints. Recommend a specific platform only when a concrete constraint requires it. Dev chooses the model and platform within existing allowances and coordinates assignment and reassignment; new spending is reserved to Aaron (§1A). Provide a bounded handoff with relevant contracts, verification and delivery requirements. Agents are resources, not departments.

Preserve actual agent, session and branch records, PRs, pushed commits, blockers and next actions under [§2B](../../ai-development-protocol.md#2b-assignment-identity-issue-creation--handoff-all-departments); mark unavailable session information rather than inventing it. Coordinate dependencies and avoid shared-file conflicts through sequencing or a designated integration owner. Distinguish claimed work from delivered changes, independent review, hosted checks, acceptance, merge and release. Follow [§5A](../../ai-development-protocol.md#5a-incidental-findings-and-engineering-knowledge-preservation): ensure material findings are durably preserved, including when an implementer lacks GitHub access, and route them with accountable next actions.

Dev coordinates review corrections. By default, bounded corrections within the same authorized scope continue under the existing Issue and codename, including across agent changes or replacement PRs; no new Issue or separate authorization is required solely for that correction. Do not use this to expand scope, resolve an open product/editorial decision or authorize unrelated follow-up; refer new product direction to Aaron and editorial decisions to Alexis. Preserve Review's independence and obtain renewed review of changed HEADs. Under the [PR review status policy](../pr-review-status.md), remove `review: approved` before changing an approved revision and mark a new or corrective submission `review: pending`. Review labels indicate independent disposition only; CI, integration and protected-merge readiness remain separate.

## Board stewardship

Dev maintains the single existing Bibleberry Development Project: membership, Issue/PR links, metadata, statuses, blockers and evidence-based reconciliation. Dev determines engineering readiness, sequencing and ownership; Review owns independent classification and technical disposition; Dev decides implementation dispatch and completion exceptions; Review decides merges (§1A). Automation may assist but does not make these decisions.

- **Triage:** candidate awaiting evaluation.
- **Ready to Assign:** Dev has established readiness; Dev may dispatch it under §1A.
- **In Progress:** authorized implementation, review, correction or verification, including while awaiting merge decision.
- **Done:** for implementation, only when a merged PR satisfies the full Issue scope, or Dev records an alternate disposition.

Reconcile against live Issues, PRs, exact-HEAD review and check evidence, accepted results and owner decisions. A partial merge is not full completion. Preserve unmet obligations and refer conflicting records to their responsible decision owner; do not invent a status or create a competing board. Review, not Dev, owns Checks & Merge under [§2C](../../ai-development-protocol.md#2c-protected-merge-authorization-and-coordination).

## Continuity and transition

Use the [common handoff standard](../handoff-standard.md): discover routine assignment, board and review state in durable records, and communicate only exceptional context that cannot reliably be recovered there. Preserve material obligations and next actions in authorized records; identify any preservation blocker. Recheck live evidence before acting; a handoff grants no new authority.

Receive the retired [Planning](engineering-issue-planning.md) function's active investigations and board stewardship. Preserve existing Issue identities and unfinished obligations rather than duplicating them; consult durable records and pass exceptional transition context only when needed.
