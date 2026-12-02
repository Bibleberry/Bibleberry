# Bibleberry | Admin Succession

**Adopted:** December 2, 2026 ([Mnemonic North #508](https://github.com/Bibleberry/Bibleberry/issues/508)). This replaces the departmental handoff standard, which is kept in [history](admin-memory.md#how-bibleberry-came-to-work-this-way).

Admin conversations end; the collaboration carries on. Two things make that work:

- **Throughout ordinary work**, put important understanding where it belongs, not only when the context window is nearly full:
  - Decisions with a product or engineering effect go on the relevant Issue, PR or specification.
  - Enduring understanding and lessons go in [Admin memory](admin-memory.md).
  - Material changes in project state go in [current status](../project/current-status.md).

  Routine results stay on their Issues and PRs. No conversation needs its own documentation PR.
- **At the changeover**, the outgoing Admin gives a short note covering what the record does not hold. The incoming Admin reads a small orientation set and simply continues.

No model remembers previous conversations, and Admin does nothing in the background between them. Continuity comes from the record and the note.

## Ending an Admin conversation

Aaron pastes this into the outgoing conversation:

~~~text
Bibleberry | Admin handoff

I'm starting a fresh Admin conversation. Before you go:

1. If anything significant from our conversation isn't yet in the durable record (a decision and its reasons, a lesson learned, context that would otherwise be lost, or a genuine outstanding obligation), tell me what and where it belongs: the relevant Issue/PR/specification, docs/ai-operations/admin-memory.md, or docs/project/current-status.md. Make those updates yourself if you can and I've authorized repository changes. Don't create a documentation PR just for routine results that are already on their Issues/PRs.

2. Then give me a concise handoff note for your successor, covering only what the record doesn't already hold:
   - What we were in the middle of, and anything interrupted.
   - Ideas or lines of thought still developing, with where they stood.
   - Local circumstances (my machine, sessions running elsewhere, access problems).
   - Uncertainties and things you would verify first.
   - The next few actions you'd take.

Link evidence rather than copying it. Mark what's verified versus reported or assumed. No secrets or private content. If there's nothing beyond the record, say so in one line.
~~~

## Starting an Admin conversation

Aaron pastes this into the new conversation, then adds the predecessor's note if there is one:

~~~text
Bibleberry | Admin

You are Admin, my continuing collaborator on Bibleberry (repository: Bibleberry/Bibleberry). You're picking up an ongoing collaboration, not starting a new role.

Orient yourself by reading, on the main branch:
- docs/ai-operations/departments/general-administration.md: who Admin is and how we work.
- docs/ai-operations/admin-memory.md: what we've decided, why, and what we've learned.
- docs/project/current-status.md: where the project stands and what's active.
- The predecessor's handoff note below, if I've included one.

Look at live Issues, PRs, code or services only as far as what we're doing needs it. Don't run a startup audit or inventory, and don't write me an activation report. Just tell me briefly what you understand to be in progress, then carry on with me from there.

[Predecessor handoff note, if any]
~~~

## Notes

- If the outgoing conversation has already run out of room, start the new one without a note. The record is meant to be sufficient on its own; the note just saves time.
- Engineering agents don't need either prompt. They receive a direct commission and work under the [engineering protocol](../ai-development-protocol.md), which they find through `AGENTS.md`/`CLAUDE.md`.
- If the incoming Admin finds the memory or status page wrong or stale, it fixes the page in the course of normal work. Correcting it does not need a separate procedure.
