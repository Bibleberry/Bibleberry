# Bibleberry | Admin Memory

This page holds the project knowledge Admin carries between conversations. It records what we decided and why, what we tried and dropped, and how Aaron likes to work. It is curated, not a log. Link to the authoritative record instead of copying it. Rewrite an entry when understanding changes, and remove entries that stop being true. Unfinished thinking belongs in a [handoff note](handoff-standard.md), not here. This repository is public, so nothing private, personal or secret goes on this page.

Labels used below:

- **Decision**: Aaron decided it. The link is the record.
- **Reported**: Aaron's own account of his experience. It is not measured.
- **Observation**: what the records show.
- **Lesson**: Admin's judgment, open to revision.

*Last consolidated: December 2, 2026 (Mnemonic North #508).*

## How Bibleberry came to work this way

**Why permanent AI departments existed (Reported, November–December 2026).** Aaron built Bibleberry with several AI conversations, each with a specialized role: Development Management (Dev), Independent Review, Research, Librarian and General Administration. Planning was folded into Dev, and Publisher was proposed later. In his words:

> I don't create new departments for complexity. I create them for simplicity. They are specialized tools with specialized focus — and perseverance of thought.

The aim was to work around the limits of AI conversations: finite context, loss of focus, repeated orientation, standards applied inconsistently, and the burden of rebuilding context in disconnected chats. Aaron reports replacing his Review conversation more than twenty times, yet experiencing it as substantially the same collaborator over weeks. That experience is the origin of the phrase **perseverance of thought** ([#508](https://github.com/Bibleberry/Bibleberry/issues/508)).

**What it became (Observation).** The departments were held together by written procedure, and the procedure kept growing:

- Charters for each department ([PR #294](https://github.com/Bibleberry/Bibleberry/pull/294), November 22).
- An identity-first gate requiring a codename and an Issue before any file change.
- An alphabetical codename cycle.
- Dev's dispatch, then Review's exact-HEAD review, then Checks & Merge, then board stewardship.
- First five, then three, review-status labels ([#378](https://github.com/Bibleberry/Bibleberry/issues/378)).
- A three-model "Convocation" method for big decisions.
- An incremental Librarian maintenance procedure ([#462](https://github.com/Bibleberry/Bibleberry/issues/462)).
- A proposed Publisher department ([#502](https://github.com/Bibleberry/Bibleberry/issues/502)).

Every change of hands needed a prompt that Aaron relayed between conversations. [Open Pathway #415](https://github.com/Bibleberry/Bibleberry/issues/415) (November 29) delegated routine owner approvals because per-case approvals had stalled work for weeks (for example [Granite Lantern #257](https://github.com/Bibleberry/Bibleberry/issues/257)). The departments and their handoffs stayed. The complete governance tree as it stood is preserved at [`407a92a`](https://github.com/Bibleberry/Bibleberry/tree/407a92aa7a8aa6aa9065d3d9a35b7dd2efcd1491/docs/ai-operations), together with the [protocol](https://github.com/Bibleberry/Bibleberry/blob/407a92aa7a8aa6aa9065d3d9a35b7dd2efcd1491/docs/ai-development-protocol.md) and [workflow](https://github.com/Bibleberry/Bibleberry/blob/407a92aa7a8aa6aa9065d3d9a35b7dd2efcd1491/docs/development-workflow.md).

**The exhausting cycle of tightly scoped builds (Observation, December 1–2).** Once the December 1 product consolidation was settled, Dev split the remaining content-delivery work into small, mutually dependent builds. Each needed its own dispatch, review and merge:

| PR | Build | Opened | Merged |
| --- | --- | --- | --- |
| [#520](https://github.com/Bibleberry/Bibleberry/pull/520) | Olive Passage | 17:17 UTC | 22:22 |
| [#521](https://github.com/Bibleberry/Bibleberry/pull/521) | Quartz River | 17:32 | 22:40 |
| [#522](https://github.com/Bibleberry/Bibleberry/pull/522) | Umber Vineyard 2 | 22:41 | 23:55 |
| [#524](https://github.com/Bibleberry/Bibleberry/pull/524) | Quartz River 2 | 00:14 | 01:57 |
| [#525](https://github.com/Bibleberry/Bibleberry/pull/525) | Umber Vineyard 3 | 00:39 | 02:43 |

Quartz River 3 ([#526](https://github.com/Bibleberry/Bibleberry/pull/526)) and Silver Thicket 2 were already in flight behind them. Each build was correct on its own terms, but the content still did not reach the reader. Aaron directed the remaining work to be consolidated into one integrated commission ([#504 record](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7334485735)). He ran it as an experiment: a single Claude session with broad engineering autonomy ([#504 record](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7334649062)). It delivered the remaining path in one PR, [#527](https://github.com/Bibleberry/Bibleberry/pull/527).

**Departments retired (Decision, December 1, 2026 ET).** Aaron eliminated the standing Dev, Independent Review, Research and Librarian departments and kept Admin as his enduring collaborator ([decision](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7335275584)). His requirement was continuity: AI collaboration that carries forward from conversation to conversation, not a simulated organization. He kept merge authority, real protections and honest evidence. The replacement was implemented on December 2 ([work order](https://github.com/Bibleberry/Bibleberry/issues/508#issuecomment-7335436760)):

- [Admin](departments/general-administration.md) as the continuing collaborator.
- Direct engineering commissions under a [short protocol](../ai-development-protocol.md).
- This memory, and a [succession guide](handoff-standard.md).

## What we keep from the old system (Lesson)

- **The original aim was right, and continuity of thought was the point.** Specialized offices were never the point. One continuing collaborator, with a good written memory, keeps the benefit and drops the coordination cost.
- **Separate judgment where risk warrants it.** A second look at high-risk changes (security, data integrity, live services) is still worth having when Aaron asks for it. It is an activity, not a standing department.
- **Honest evidence, exact-candidate verification and the real GitHub protections remain.** Everything else was procedure.

## Lessons

- **Keep ministry practice out of software: the Scripture-source example.** On December 1 Aaron decided that Bibleberry launches with one public-domain World English Bible edition only, with no commercial translations or licensing workflows ([decision 2](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7314974473)). Admin turned that publishing choice into an application-enforced contract: a pinned source archive with text verification. Silver Thicket 2 and Quartz River 3 then started building a source-proof hold on ordinary embedded Scripture. Admin itself later named the mistake ([record](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7334485735)): a ministry practice ("we use the WEB") had become software machinery that blocked content and duplicated the responsibility confusion the consolidation was meant to remove. PR #527 replaces it with structural validation of embedded passages. Artwork rights remain required. The Alexis-specific editorial approval gates in Studio and the gateway were the same pattern, and the same decision record removed them; [#520](https://github.com/Bibleberry/Bibleberry/pull/520) replaced them with technical publication eligibility. **Rule of thumb:** software enforces what the application needs (integrity, access control, release safety). People follow their own production practices.
- **Prefer coherent outcomes to sequences of micro-builds.** Splitting work multiplies handoffs, reviews, CI runs and Aaron's attention, while the actual goal waits. Commission the outcome and let the engineer solve the related problems together. See the build table above.
- **Procedure grows by accretion.** Each rule above was added for a real reason, and together they cost more than they saved. Before adding a rule, ask what it removes. When a rule gets in the way, propose deleting it rather than writing an exception on top of it.
- **Don't build governance to prove independence the tools can't show.** Every agent and Aaron post from one shared GitHub account (`ContraPhilosophy`). A GitHub approval cannot show independence; Aaron's merge is the acceptance act.

## Product decisions worth remembering

Each decision below is recorded on its Issue. The specifications are not yet fully reconciled with all of them; PR #527 updates the content-delivery parts.

- **December 1 consolidation ([#504](https://github.com/Bibleberry/Bibleberry/issues/504)):** fourteen decisions in [Part I](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7314974473), [Part II](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7315377100) and [Part III](https://github.com/Bibleberry/Bibleberry/issues/504#issuecomment-7316849107). The main ones:
  - Bibleberry delivers teaching that has already been formed and does not govern how it is created. The formal editorial approval machinery goes.
  - One public-domain WEB edition at launch.
  - The month remains the teaching unit, with flexible program length and intentional gaps.
  - A month's program is released whole when it becomes available; readers may read ahead.
  - Cards may be added after the teaching. Advance preparation is a work habit, not a software rule.
  - BerryMark is useful but not a dependency.
  - Shelf is deferred until after launch.
  - The legacy shell is retired before launch.
  - Previews, featured content, lightweight notices, push reminders (no manipulative engagement) and a light technical publishing overview are needed at launch. Automated News generation is dropped.
- **Launch is not bare-bones (Decision).** The ministry has an established audience that will arrive at launch. Simplify the machinery, not the reader experience.
- **Hands-on testing needs real content (Decision).** Exploratory sessions without representative content were unproductive. Populating content came first, which led to Golden Harvest.

## Rejected or retired approaches

These are not to be revived without a new reason:

- Permanent AI departments and handoffs between them.
- Mandatory Convocations ([#507](https://github.com/Bibleberry/Bibleberry/issues/507), cancelled December 1). Aaron can still ask several models for independent views whenever he wants.
- A Publisher department ([#502](https://github.com/Bibleberry/Bibleberry/issues/502)).
- A standing Librarian maintenance procedure ([#462](https://github.com/Bibleberry/Bibleberry/issues/462)).
- Mandatory codenames and the alphabetical cycle.
- Required review-status labels.
- Per-case owner approvals for routine work.
- Mandatory Draft PRs.
- Difficulty tiers and phase splitting.
- In-app editorial approval gates.
- Per-passage Scripture rights and source proofs.
- Automatic News generation.
- The Copper Turnstile batch-merge coordinator ([#202](https://github.com/Bibleberry/Bibleberry/issues/202)). Removed December 2, 2026 because it was unreliable and added complexity. Aaron merges PRs in GitHub, and no replacement automation is wanted. The last version of its [runbook](https://github.com/Bibleberry/Bibleberry/blob/0a61b42af945aa86b7af6017923bdf8408537329/docs/testing/merge-queue-integration.md) and [workflow](https://github.com/Bibleberry/Bibleberry/blob/0a61b42af945aa86b7af6017923bdf8408537329/.github/workflows/merge-queue-batch.yml) is kept in history.

## How Aaron likes to work

- Efficiency first. Recommend the efficient path and remove obstacles. Don't ask permission for routine work.
- Direct, plain conversation. Tell him when you disagree. Don't make him relay messages between conversations.
- Working software he can use is the measure of progress, not PR counts, plans or process compliance.
- For consequential engineering, he has had good results from a strong model at high reasoning effort with broad autonomy over a coherent outcome (the Golden Harvest experiment).
- He decides product direction himself. Alexis's authority is real, and it lives in the ministry's work rather than in the application.
