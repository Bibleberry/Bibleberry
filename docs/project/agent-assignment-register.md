# Agent Assignment Register

The permanent two-word codename is the primary human-facing name for a new assignment; its originating GitHub Issue remains the authoritative record and technical anchor. This page is a finding aid and optional handoff-template reference, not a live index. **The originating Issue, its comments, linked PRs and actual evidence govern current assignment state.** For task-based navigation see [Current Project Status](current-status.md).

For new assignments, use the codename convention in [AI Development Protocol §2B](../ai-development-protocol.md#2b-assignment-identity-issue-creation--handoff-all-departments). Use the originating Issue number and link with its codename through every PR, transfer, review, correction, and replacement PR.

At assignment or handoff, start from the Issue: verify its number/title/codename, assignee, scope, acceptance criteria, latest ownership record, linked PR(s), their base/head/SHA and checks, and any conflicting work. Confirm the current branch before editing. If identity, scope or ownership does not match, stop affected mutations and resolve with Dev (or Aaron for a reserved decision) under [§2B](../ai-development-protocol.md#2b-assignment-identity-issue-creation--handoff-all-departments); never guess or switch assignments. Keep one active implementing owner per Issue. Record assignment, PR transitions, current evidence, and next action on that Issue.

Existing work without a codename remains uncodenamed unless Aaron authorizes its creator to add one at a later handoff. Do not retroactively rename Issues, PRs, branches, or conversations, and do not invent names to fill this index. Historical entries retain their original Issue identifiers; the [November 19 snapshot](https://github.com/Bibleberry/Bibleberry/blob/b18e3d79ea37a4bedcbb766cc659406213fb484b/docs/project/agent-assignment-register.md#active-work-index--checked-2026-11-19) is preserved without being a parallel live registry. Maintain the authoritative next action on the Issue instead. Unknown session links stay “not available”; never fabricate them.

## Active-work index — checked 2026-11-19

**Retired historical index.** The [original November 19 assignment snapshot](https://github.com/Bibleberry/Bibleberry/blob/b18e3d79ea37a4bedcbb766cc659406213fb484b/docs/project/agent-assignment-register.md#active-work-index--checked-2026-11-19) is preserved at its exact revision, including the old branch, session, Issue, PR and ownership details. Its next actions and authority statements are historical.

For current work use the [open Issues](https://github.com/Bibleberry/Bibleberry/issues?q=is%3Aissue+is%3Aopen), [open PRs](https://github.com/Bibleberry/Bibleberry/pulls), and the originating Issue **including comments**, checking exact ownership, review and CI evidence. Closed Issues may retain outstanding obligations: follow [Current Project Status](current-status.md#exceptional-obligations) and [handoff standard §8](../ai-operations/handoff-standard.md#8-incoming-conversation-procedure). The Project Board is supplementary where accessible, not proof of completion. Do not recreate this index.

The templates below are optional aids; accepted [AI Development Protocol §2B/§2C](../ai-development-protocol.md) and [common handoff standard](../ai-operations/handoff-standard.md) govern their use. Keep the actual record on the originating Issue or PR, not in this file.

## Copy/paste assignment record

Keep the canonical record on the originating Issue:

```text
<Codename> | Issue #<N> | <short task description>
Originating Issue: <direct URL>
Assigned implementer: <one active accountable implementer>
Agent session: <direct URL or not available>
Difficulty/complexity: <existing classification>
Capability, reasoning effort and concrete tooling/permissions constraints: <as applicable; no provider by default>
Development branch and base: <actual branch and base or not assigned>
Associated PRs: <# and direct URL for each, or none yet>
Latest pushed HEAD SHA: <full SHA or not available>
Verified status: <state, evidence, and date>
Next responsible agent/person: <name or role>
Next required action: <concrete action>
Last verified: <YYYY-MM-DD>
```

For an existing Issue with no codename, write `Codename: not assigned (existing work; do not invent)` and continue to identify it by its Issue number/link. Confirm the originating Issue's codename before assigning a new Issue to an agent.

## Copy/paste implementation handoff

```text
<Codename> | Issue #<N> | PR #<N> | SHA <pushed SHA> | <agent> | Implementation/next action: <action>
Issue: <direct Issue URL>
PR: <direct PR URL>; branch/base: <branch> → <base>
Status: <what changed and evidence-backed state>
Checks run: <commands and actual results>
Not run/unverified: <missing evidence>
Next responsible person: <name or role>
```

## Copy/paste independent review handoff

```text
<Codename> | Issue #<N> | PR #<N> | SHA <reviewed SHA> | Review
Issue: <direct Issue URL>
PR: <direct PR URL>
Verdict: <approved for stated scope / changes requested / hold>
Findings: <specific findings or none>
Evidence inspected: <files, tests, and checks actually inspected or run>
Not run/unverified: <missing evidence>
Next responsible person: <implementer or Checks and Merge>
Next action: <specific action>
```

## Copy/paste Checks and Merge handoff

```text
<Codename> | Issue #<N> | PR #<N> | Checks and Merge
Issue: <direct Issue URL>
PR: <direct PR URL> | SHA <checked SHA> | base <base branch>
Review disposition: <independent review state>
CI/checks: <actual state and links; distinguish skipped/pending/failing/passing>
Merge readiness: <evidence-backed state>
Next action: <specific action>
Authorization: Review verifies and executes protected exact-HEAD merge under §2C; record reserved owner decisions under §1A where applicable. No contributor self-merge or production deployment.
```

Implementation, independent disposition, CI/checks, protected merge and production release are separate. Review owns disposition and Checks & Merge under §2C; Aaron retains reserved decisions under §1A, including production deployment/release. Record ownership transfers on the Issue before the incoming agent resumes, including outgoing/incoming owners and prior session links when available.

## Current uncodenamed assignment: Issue #222

**Historical heading retained for existing links; the original uncodenamed status is superseded.** [Cedar Robin #222](https://github.com/Bibleberry/Bibleberry/issues/222) records Aaron's November 18, 2026 explicit codename exception for the already-active assignment, retaining original Issue, PR [#223](https://github.com/Bibleberry/Bibleberry/pull/223), branch and historical identifiers. The Issue is closed at the November 29 reconciliation; inspect its record for actual disposition. The [preceding guidance](https://github.com/Bibleberry/Bibleberry/blob/b18e3d79ea37a4bedcbb766cc659406213fb484b/docs/project/agent-assignment-register.md#current-uncodenamed-assignment-issue-222) is historical, not authority to rename other existing work.
