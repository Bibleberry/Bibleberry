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


**Launch readiness and recovery.** Distinguish a conditional commission from an assignment ready to start. Before giving a start-now commissioning prompt, verify required dependency PRs are merged into accepted main, required artifacts/contracts exist and an implementation slot and owner are available; record the release of any Dev-imposed hold on the originating Issue with the evidence and direct dispatch link. A conditional handoff must explicitly say what remains held, who verifies release and when work may begin; never override an owner-imposed hold. Identify the originating Issue separately from dependency Issues/PRs. Use numbered human-facing names for subsequent substantive build commissions (e.g., Jade Kestrel 2, Jade Kestrel 3), preserving the permanent codename, originating Issue and historical references under §2B; ordinary corrections and handoffs do not themselves create a new build.

For environment-dependent work, identify required tool versions, runtime/access constraints and the intended verification environment. Where appropriate, explicitly authorize bounded, free local provisioning of missing routine development tools from trusted distributions, preferring an isolated user-owned installation and pinned versions where required. Verify actual readiness before running tests. Do not treat an absent installable client as an automatic terminal blocker, but do not assume installation or runtime success, change repository dependencies outside scope, make unapproved privileged/system-wide changes, access secrets, weaken guards, use hosted services or incur new spending. If safe provisioning or execution is blocked, record the concrete failure, next owner/action and any released capacity.

When an otherwise valid assignment is blocked by a retrieval or connector failure, try supported alternative read-only access to the same durable record (e.g., the direct comment permalink or authenticated GitHub CLI/API). Dev may recover and relay the verified actionable dispatch and evidence, linking the originating record and explicitly resolving any Dev-imposed launch hold. Do not substitute a dependency PR for the assignment identity, guess at missing authorization or bypass actual identity, ownership or scope conflicts. Keep these details in the existing dispatch or handoff record; no separate launch report is required.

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
