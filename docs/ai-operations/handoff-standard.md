# Bibleberry | AI Department Handoff Standard

**Status:** Organizational standard; Stage B continuity revision proposed, pending acceptance  
**Authority:** Aaron Waid, Project Owner  
**Applies to:** All permanent AI departments within the Bibleberry development organization  
**Repository:** `Bibleberry/Bibleberry`  
**Document path:** `docs/ai-operations/handoff-standard.md`

---

## 1. Purpose

A conversation is temporary; the department is permanent. A successor should be able to assume a department from its appointment, accepted charter and shared records, without an exhaustive inventory or a predecessor's chat. GitHub is the durable shared record. Preserve exceptional context that cannot reliably be recovered there, not a second copy of routine state.

**Quick access:** [Outgoing department message](#111-message-to-the-outgoing-conversation) · [Incoming department message](#112-message-to-the-incoming-conversation).

## 2. Two Components of Departmental Continuity

### A. Permanent Department Charter

The accepted charter under `docs/ai-operations/departments/` defines the department's mission, responsibilities, authority, restrictions, relationships and sources of truth. The [responsibility map](department-responsibilities.md) identifies the four permanent departments and their subsidiary functions. Neither a handoff nor an appointment changes these boundaries; charter changes require Aaron's approval and an appropriate repository change.

### B. Temporary Operational Handoff

An optional exception note conveys information the successor cannot reliably recover from accepted documents and GitHub, such as interrupted or unrecorded work, temporary instructions or authorizations, non-obvious obligations, access gaps and useful behavioral lessons. It is not a competing source of truth or a prerequisite for appointment. No substantive note is needed when there are no exceptions. Routine notes need not be committed.

## 3. When a Handoff Occurs

Aaron appoints a successor when he chooses to replace a conversation. The outgoing conversation should preserve continuity, not initiate new work merely because a transition was requested. A transition does not itself authorize new implementation, repository changes, dispatch, merge, deployment or organizational changes.

## 4. Required Operational Handoff Content

There is no required comprehensive handoff inventory. When exceptions exist, communicate only what the successor needs to recover or act safely. Preserve material decisions and obligations in the appropriate authorized durable record rather than relying solely on a note. If preservation is blocked, identify the access gap and accountable next action.

### 4.1 Department Identification

The appointment identifies the department and repository. The successor verifies the charter and jurisdiction against accepted `main`; a note does not establish authority.

### 4.2 Current Operational Summary

Include only unusual circumstances or interrupted work that cannot reliably be recovered from shared records.

### 4.3 Work Completed During the Conversation

Do not inventory routine completed work. Where an exception matters, distinguish accepted results from proposals, unmerged work, reports and unverified claims; link evidence where available.

### 4.4 Decisions and Authorizations

Preserve temporary instructions, actual scope, conditions, expiry or revocation and outstanding approvals when relevant. A recommendation is not an owner decision; a note does not create or expand authorization.

### 4.5 Active and Unresolved Matters

Keep the durable next responsible party and action on the originating Issue or appropriate authorized record, including material incidental findings under [AI Development Protocol §5A](../ai-development-protocol.md#5a-incidental-findings-and-engineering-knowledge-preservation). Identify an unrecorded exception and preservation blocker in the note when a durable write is unavailable. Use existing assignment identities and links; do not create a parallel tracker.

### 4.6 Verification Checkpoint

Record a checkpoint in the note only when it is needed to recover an exception: what was verified, when, the evidence link and any gap. Historical observations are not current evidence. At the point of action, independently verify the relevant live identity, authorization and state, including the exact candidate and review, checks, integration and merge safeguards in [§8](#8-incoming-conversation-procedure).

### 4.7 Immediate Next Actions

An exceptional next action should name its responsible party, prerequisite and authorization boundary. Listing an action does not authorize it.

### 4.8 Department-Specific Continuity

Preserve non-obvious obligations and temporary conditions specific to the department; use its charter and durable Issue/PR records for normal responsibilities and state. Subsidiary functions and resources transfer with their parent department.

---

## 5. Source-of-Truth Rules

- Approved product specifications define intended behavior; the canonical roadmap governs engineering sequencing.
- Accepted repository code establishes the implemented baseline. Department charters and common policies define standing responsibilities and limits.
- GitHub Issues establish assignment identity, authorized scope, ownership and durable next action. PRs, reviews, commits and CI runs establish submitted work and verification evidence.
- A temporary note helps navigate exceptions; it does not override accepted policy or live evidence.

Discover obligations through existing GitHub Issue labels, assignees and the Project board, along with relevant Issue bodies and comments, PRs and charter references. Search open repository Issues for department or role names and responsibility terms such as `Checks & Merge`; search comments for standing direction when the body or metadata is stale or incomplete. Inspect the underlying authorization (§1A) and evidence before acting. Check relevant closed records when needed. These are complementary navigation aids, not proof that metadata is complete or that an assignment is authorized. Reconcile discrepancies with the responsible owner, communicate access gaps and do not invent a separate registry.

**Example — Ancient Codex [#377](https://github.com/Bibleberry/Bibleberry/issues/377):** The Issue body reflects an earlier checkpoint. The [owner-directed standing Review obligation](https://github.com/Bibleberry/Bibleberry/issues/377#issuecomment-7245254161) calls for collecting naturally occurring negative enforcement evidence during ordinary development, within its explicit limits; [subsequent evidence](https://github.com/Bibleberry/Bibleberry/issues/377#issuecomment-7250870096) is partial, not completion. Keep #377 open until the remaining evidence and owner acceptance are established. The retrieved Issue had no labels or assignees; existing `area:verification` and `infrastructure` labels can help surface it, while no role-specific label was observed. After acceptance of this standard, the responsible authorized role should update the existing Issue's durable next-action record and suitable existing labels, assignee and board state to reflect the owner direction and evidence; communicate any access gap. Metadata alone is not proof of completeness. This example does not itself authorize or perform a live mutation, fixture, deliberate failure, settings change or merge; do not create a fixture or change settings for this discovery.

## 6. Assignment Identity and Two-Word Codenames

Human-directed assignments that change repository files or produce PRs require the originating Issue and permanent two-word codename under [AI Development Protocol §2B](../ai-development-protocol.md#2b-assignment-identity-issue-creation--handoff-all-departments), across all departments. Any department may create worthwhile, bounded, deduplicated candidate Issues within standing routine authority, including non-engineering candidates, applying that convention; candidate creation does not authorize implementation. Read-only research or advice alone requires no new Issue.

### 6.1 New assignment names

The authorized creator applies §2B's cycle and Issue-creation rules. The originating Issue supplies cycle history; no separate registry, sequence record, word scan, reservation or routine reconciliation is required.

### 6.2 Assignment continuity

Reuse the existing codename and originating Issue for corrections, replacement PRs and transfers. Repository-qualified Issue references distinguish overlapping names; do not rename existing work to avoid overlap.

### 6.3 Relationship between codenames and GitHub Issues

The codename is the human-readable identity; the originating Issue is the durable authoritative assignment record. For example, **Steady Finch | Issue #269** identifies both. Neither identifier replaces the other.

### 6.4 Consistency across the organization

Carry the same identity through Issue and PR titles, formal handoffs, reviews and cross-department coordination as §2B requires. A descriptive branch name is useful, but a traceable platform-generated branch need not contain the codename or Issue number; record the actual branch, base, owner, Issue and PR. Before a branch, file edit or PR, verify authorization, scope, ownership, Issue and codename; create an originating Issue first when none covers the work under the applicable candidate authority. The named automated dependency bot exceptions do not waive review or merge controls.

### 6.5 Codenames survive agent and conversation changes

Agents and conversations change; assignment identity does not. Do not invent a new codename for a transfer, correction, replacement PR or deferral. Do not arbitrarily rename an older uncodenamed Issue.

### 6.6 Required assignment identification in handoffs

When an exception note or formal handoff discusses an assignment, identify its repository, codename and originating Issue link, plus relevant PR link, responsible party and next action. For implementation or review handbacks, follow §2B's exact pushed SHA and verification reporting requirements; refer to durable evidence rather than duplicating a department-wide inventory.

### 6.7 Governing principle and existing policy

The [AI Development Protocol §2B](../ai-development-protocol.md#2b-assignment-identity-issue-creation--handoff-all-departments) governs assignment identity. Codenames identify work; originating Issues establish its official record.

---

## 7. Accuracy and Evidence Requirements

Distinguish verified facts from reports, assumptions, proposed work and stale observations. Give evidence links and verification times when material. If GitHub or another required system is unavailable, disclose the gap, preserve the last confirmed state and do not claim verification. Do not invent authorizations, identities, links or results. Preserve material findings in authorized durable records; use sanitized restricted-record references where needed.

Never put credentials, tokens, private keys, sensitive user information or exploitable security details in a note or public record. Follow applicable security and restricted-disclosure procedures.

## 8. Incoming Conversation Procedure

1. Accept Aaron's appointment naming the department and repository. On accepted `main`, verify the department against the [responsibility map](department-responsibilities.md), locate and read its charter, and read the common authority and navigation documents it requires, including this standard and applicable local governance. Consult relevant sections of the [AI Development Protocol](../ai-development-protocol.md) as the task requires. If identity or jurisdiction conflicts or cannot be verified, report the gap and stop affected actions rather than inventing authority.
2. Discover responsibilities and outstanding work from the charter and existing GitHub labels, assignees, board, Issues and comments, and relevant PR evidence. Treat an optional exception note as a navigation aid; reconcile any discrepancy with the durable record. A missing note does not prevent appointment.
3. Act on routine requests within existing verified authority without a separate activation report or second permission to resume. Appointment and a note do not grant new authority: seek the actual required approval when scope, implementation, dispatch, settings, merge, release or another action requires it. Temporary authorization must be verified for its exact scope, conditions and continued validity; do not infer it from a predecessor's report.
4. At each action, verify current assignment identity, ownership, authorized scope, relevant accepted base and live evidence as required by the charter and protocol. Preserve codenames and originating Issues. If access, evidence or authority is insufficient, stop the affected action and report the blocker and next responsible party.

**Review and merge safeguards remain unchanged.** For software or technical changes, independent Review's disposition must apply to the exact current candidate; for strictly administrative/governance documentation Review may record a lightweight disposition. Before readiness or protected merge, independently verify live PR identity, current HEAD, formal disposition and reviewed SHA, applicable hosted CI and other checks on the correct candidate, findings, base/integration compatibility, Draft and queue/auto-merge state, protections and any reserved-category owner decision. A label, handoff or green CI alone is not approval. A changed HEAD invalidates readiness and normally requires renewed independent review. The narrowly bounded owner-authorized mechanical integration exception applies only when **every** condition in [AI Development Protocol §2C](../ai-development-protocol.md#2c-protected-merge-authorization-and-coordination) is independently verified, including original reviewed and integration SHAs, provenance, non-overlap, fresh exact-candidate checks and protections; otherwise hold for fresh review. Follow the [PR review status policy](pr-review-status.md), protected execution and stop conditions, and verify the accepted result. Review merges under the standing merge delegation ([§1A](../ai-development-protocol.md#1a-owner-authority-and-standing-delegation)); production release is reserved to Aaron. Do not bypass protections or treat appointment as release authority.

## 9. Handoff Quality and Length

An exception-only note of roughly 100–300 words or less is illustrative, not a quota or maximum. Use more when necessary to preserve a material exception; provide no substantive note when none exists. Link durable records rather than copying Issue bodies, PR discussions, charters or routine historical inventories. Never omit safety-critical context to meet a word target.

## 10. Standard Operational Handoff Template

Use this optional structure only for exceptions; omit empty sections:

**Department and repository:**  
**Exception and durable evidence link:** interrupted/unrecoverable work, non-obvious obligation or access gap.  
**Temporary instruction or authorization:** source, scope, conditions and expiry if known.  
**Next responsible party and action:** prerequisites, verification gaps and any required approval.  
**Useful behavioral lesson:** only if not reliably recoverable elsewhere.

Use the codename and originating Issue link for any Issue-backed matter. Mark unknowns and blocked durable preservation explicitly. This note does not replace assignment-specific handback requirements.

## 11. Standardized Conversation Transition Messages

These are the canonical transition prompts. The outgoing prompt is optional; the incoming appointment requires the department name and repository, not a predecessor report. General Administration, Research, Development Management (including Project Board Stewardship and coding agents), and Independent Review (including Checks & Merge) are the four permanent departments; their subsidiary functions are not separate appointments.

### 11.1 Message to the outgoing conversation

Copy the block when useful. No exhaustive handoff is required.

~~~text
# Bibleberry | Optional Department Continuity Note

I am replacing this departmental conversation. Preserve material decisions, obligations, next owners and actions in the appropriate authorized durable records if needed and within your existing authority. Do not start new work or expand your authority for this transition.

Give me only exceptions a successor cannot reliably recover from accepted documents and GitHub: interrupted or unrecorded work, temporary instructions or authorization and their limits, non-obvious obligations, access or preservation gaps, and useful behavioral lessons. Link evidence and name the next responsible party and action. Preserve assignment codenames and originating Issue references. Distinguish verified facts from reports and unknowns; never include secrets or sensitive details.

About 100–300 words or less is illustrative, not a quota. Say there are no exceptions if none exist. Do not produce an exhaustive inventory.
~~~

### 11.2 Message to the incoming conversation

Fill in the department and repository, and optionally supply an exception note.

~~~text
# Bibleberry | Department Appointment

You are appointed to the existing permanent department: [department].
Repository: [repository URL or owner/name].

Verify your department and charter on accepted main against docs/ai-operations/department-responsibilities.md. Read the charter, docs/ai-operations/handoff-standard.md and the common and repository-specific authority/navigation documents your role requires. Consult relevant sections of the AI Development Protocol as the task requires. If identity, jurisdiction, access or authority cannot be verified, report the gap and stop affected actions.

Discover current obligations through the charter and GitHub labels, assignees, Project board, Issues and comments, and relevant PRs. Metadata is a navigation aid, not proof of completeness. An optional exception note may follow; it is not required and does not grant authority. Preserve established codenames and originating Issue identities.

Carry out routine requests within existing verified authority; do not wait for a separate activation report or permission to resume. Before each action, verify live identity, scope, ownership, relevant evidence and any temporary authorization or reserved-category owner decision. Follow independent exact-candidate review, applicable CI, protected merge and release safeguards, including the narrow integration exception only when all its conditions are met. Do not infer new implementation, settings, dispatch, merge or release authority from this appointment.
~~~

**Maintenance:** Aaron authorizes changes to this standard through the normal Issue/PR/review process. Departments must not maintain competing prompt versions.

---

## 12. Organizational Ownership

Aaron retains authority over departmental responsibilities, organizational changes and this standard. General Administration coordinates permanent charter and common-procedure maintenance. Departments may recommend improvements but may not independently expand authority or redefine another department's responsibilities during a transition.

## Governing Principle

**The department's responsibilities remain stable. GitHub preserves the authoritative record. Exceptions travel when needed. Aaron retains control.**
