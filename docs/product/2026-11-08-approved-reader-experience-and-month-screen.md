# Bibleberry — Approved Reader Experience, Navigation & Acceptance Specification

> **CONSOLIDATED AUTHORITATIVE PRODUCT SPECIFICATION — November 21, 2026 consolidation; reconciled November 30, 2026**  
> **Decision lineage:** Consolidates Aaron Waid's November 5 responsive-orientation approval, November 6–8 reader-experience and Month Screen approvals, November 20–21 R06 navigation/UX approvals, and **G01–G09** in [Issue #22](https://github.com/Bibleberry/Bibleberry/issues/22), together with the November 20 first-internal-alpha scope boundary in [Roosting Falcon #260](https://github.com/Bibleberry/Bibleberry/issues/260#issuecomment-7042529764). Later explicit owner decisions on [November 24](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7151254061), [November 27](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7210884779) and [November 29](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7257323698) are incorporated in their affected sections below; the November 27 decisions authorize only bounded implementation increments.  
> **Supersession rule:** Later explicit owner approvals supersede conflicting earlier exploratory requirements, working notes, mockups, Issue proposals, and code fixtures. This file stays at its existing canonical path so all repository and Issue references resolve to **one** authoritative reader-experience specification.  
> **Scope & authorization boundary:** Governs approved reader behavior, global information architecture, participation/security invariants, and integrated prototype/alpha acceptance criteria. **This document is not evidence that the connected R06 application has been built or accepted**, and it does **not** authorize coding, schema/service mutations, merging, content publication, event production, or an internal-alpha/public release Go.  
> **Primary owners:** Aaron Waid approves product, UX, creative implementation, engineering scope, and merge/release decisions. Alexis Waid creates and holds editorial/theological authority over substantive teaching; participation and achievement mechanics are derived from her teaching and may never dictate it.  
> **December 2, 2026 launch scope simplification** ([#531](https://github.com/Bibleberry/Bibleberry/issues/531)): Aaron reduced launch scope after hands-on use of the populated December corpus. The Shelf, Active Focus, `Continue Your Study`, the Today account invitation, Browse All Months, Library search and year groups, Field Notebook year/month calendars, Collections search (Cards and Saved Scripture), the Appearance & Settings screen, seasonal and manual palettes, the earned-Card announcement setting and the independent one-time post-rollover continuation (G02) are **retired from launch scope**. See [Launch scope simplification](#launch-scope-simplification-december-2-2026); the affected sections below are rewritten to match. Earlier text about those features is history, not a requirement.  
> **December 3, 2026 navigation and interaction refinement** ([#534](https://github.com/Bibleberry/Bibleberry/issues/534)): **Settings** replaces **More**; **Ministry News** moves into **Library** (the `Today` shortcut stays); primary tab selection opens that destination's landing screen; manual month selection is retired; **Monthly Discoveries** move above the Challenge list; ordinary available Challenges carry no `Available` badge; **Continue** stays a lightweight automatic bookmark. See [Navigation and interaction refinement](#navigation-and-interaction-refinement-december-3-2026).  
> **Read with:** [Canonical Six-Phase Roadmap](application-development-roadmap.md) (sole implementation sequence), [CMS Content & Publishing Architecture](../architecture/content-management-and-publishing.md), [Gamification & Achievements](gamification-and-achievements.md), [Responsive Layout & Orientation](responsive-layout-and-orientation.md), [Accounts & Sync](../architecture/user-accounts-and-sync.md), [Internal Alpha Readiness](../project/internal-alpha-readiness.md), [Current Project Status](../project/current-status.md), and [AI Development Protocol](../ai-development-protocol.md).

---


Reader delivery follows [Olive Passage technical publication eligibility](../architecture/content-management-and-publishing.md#technical-publication-eligibility-for-olive-passage). Today, direct Challenge links, the Month Screen, Library, preview, and News use published, technically valid content at the applicable release boundary. Cards remain hidden until earned. Actual editorial authority and the current calendar, roster, and participation rules continue to apply.

<a id="launch-scope-simplification-december-2-2026"></a>

## Launch scope simplification (December 2, 2026)

Owner decisions recorded on [#531](https://github.com/Bibleberry/Bibleberry/issues/531). They supersede any conflicting requirement in this document and in its acceptance matrix.

| Area | Launch behavior | Retired or deferred |
|---|---|---|
| **Today** | Today's teaching (open, resume, Read Again, Explore This Month), the compact current-month link, Ministry News, and the inline earned-Card announcement. | Optional account invitation panel; `Continue Your Study` and Active Focus; the independent one-time post-rollover continuation (G02), removed by Aaron's [owner decision, December 2](https://github.com/Bibleberry/Bibleberry/pull/532#issuecomment-7358154144) with no replacement reminder. Saved reading positions, completions and Cards are kept; historical teaching resumes from its Month Screen. |
| **Library** | Titled **Library**. Shows **Foundations**, **Resources** and (from [December 3](#navigation-and-interaction-refinement-december-3-2026)) **Ministry News** navigation blocks, then every available past month as one simple newest-first list that opens the month's Month Screen. An empty list is a normal state; a delivery failure is shown as an error with Try Again. | The Shelf (membership, capacity, protection, eviction, replacement, Active Focus, rollover admission), Browse All Months, month/theme search, year groups, "Past Studies" and "Explore Library" copy. Historical months keep full reading, resume, completion and Card credit. |
| **Foundations & Resources** | Each has its own destination reached from Library. Podcasts & Resources moved from More to Library. Both show a plain empty state until real content exists. | Resource categorization (later decision). Nothing is fabricated. |
| **Collections** | Earned Scripture Card preview, **Field Notebook** and **Saved Scripture**. The Field Notebook shows earned Cards grouped by original publication month, newest month first, and only months that hold earned Cards. | Year browsing, the twelve-month calendar, empty or future month placeholders, and all Collections search (earned Cards and Saved Scripture), deferred. Card rules, identities, awards, Saved Scripture records, recent/by-book browsing, details and removal are unchanged. |
| **More** (now **Settings**, [December 3](#navigation-and-interaction-refinement-december-3-2026)) | Ministry News (featured item and full list; moved to Library on December 3), Account & Progress, About Bibleberry, Review Introduction, App Tutorial, and an inline **Light / Dark / System** appearance control (System by default, saved in the reader profile). | The Appearance & Settings screen, seasonal and manual palettes, the earned-Card announcement setting. New readers get announcements (the default); a reader's earlier explicit opt-out stored on the device is still honored and never rewritten. |
| **Challenge Player** | Previous, Next, Finish, autosave, resume and Read Again unchanged. **Start from Beginning** appears only as a secondary action on the final screen. | The recurring Start from Beginning control on earlier screens. |
| **Language** | Short reader-facing labels; genuine errors and data-loss disclosures stay. | Explanatory paragraphs about implementation limits, administrative rules or unavailable features. |

Stored data is not migrated or deleted. Retired local records (the guest Shelf store, the prior-month offer marker) stay where they are and are no longer read or written by the R06 reader; the announcement preference is still read but no longer written; the reader profile keeps carrying its retired palette and invitation fields unchanged. The account sync contract keeps accepting a stored account Shelf so existing account data is untouched; the reader no longer sends or displays it.

<a id="navigation-and-interaction-refinement-december-3-2026"></a>

## Navigation and interaction refinement (December 3, 2026)

Owner decisions recorded on [#534](https://github.com/Bibleberry/Bibleberry/issues/534) after Aaron's walkthrough of the populated reader. They supersede any conflicting requirement in this document, including the December 2 table above and the acceptance matrix.

| Area | Behavior | Retired or superseded |
|---|---|---|
| **Opening-screen controls** ([#536](https://github.com/Bibleberry/Bibleberry/issues/536)) | On the **first** screen, the Challenge Player omits **Previous** and the Monthly Introduction omits **Back**; both are removed, not disabled, and reappear on subsequent screens. Forward controls stay right-aligned. Exit, the Introduction's X close control, progress and completion behavior are unchanged. | Disabled Previous and Back on the first screen. |
| **Primary navigation** | Four destinations: **Today \| Library \| Collections \| Settings**, each with a decorative icon (Settings uses a gear) that gives way to the label when enlarged text wraps the bar on a phone. Primary navigation stays anchored to the bottom of the application viewport (a rail on wide displays); only the content area scrolls, and the document never scrolls past the bar. | The **More** destination. |
| **Tab selection** | Selecting a primary tab always opens that destination's **landing screen** at the top, whether or not it is already active. Browser and native **Back** still return through the screens the reader actually visited, with their scroll and focus. Challenge resume, reading positions and the Month Screen return after `Exit`/`Finish` are unchanged. | Restoring a tab's last-opened nested screen on tab selection (§2.3, November 20). |
| **Today** | The date above the heading reads like `Wednesday \| December 2, 2026`, from the gateway-authorized reader-local date. Publication identifiers, date calculations and availability are unchanged. | The machine-formatted `2026-12-02`. |
| **Month Screen** | Order: publication heading and information; Monthly Introduction and the compact completed/total count (no bordered box); **Monthly Discoveries**; then the full chronological weekly Challenge list. A newly opened Month starts at its top; returning from a Challenge restores the saved position. Challenge dates omit the year (`Wed, Dec 2`). **Completed**, **In progress**, the highlighted **Continue** and indicators for **Coming Soon** and **Unavailable** content stay; an ordinary available Challenge has no badge. | The previous / year-month field / Go / next month selector; the `Available` badge; Discoveries below the list; automatic positioning at the current week; Discoveries copy describing hidden qualification and update mechanics. |
| **Continue** | A lightweight automatic bookmark: the most recently active unfinished Challenge in the month is highlighted **Continue**; other unfinished Challenges keep **In progress**. It is not a recommendation and has no management controls. | — (Active Focus and the Shelf stay retired.) |
| **Library** | **Foundations**, **Resources** and **Ministry News** navigation blocks, then the available past months. | Ministry News on More. |
| **Settings** | **Account & Progress**, the inline **Light / Dark / System** appearance control, **About Bibleberry**, **Review Introduction** and **App Tutorial**. Earlier `#/more` links and stored navigation resolve to Settings. | The More featured news item and News entry. No new preferences or nested settings categories. |

Nothing about Scripture Cards, award rules, earned-Card access, hidden unearned content, participation records, authorization or content delivery changes. A navigation session stored by an earlier version starts fresh (its URL still resolves); no reader data is migrated or deleted.

## 1. Authority, Precedence & Retained Core Principles

**This document is the single authoritative product specification for Bibleberry's reader experience, global navigation, and integrated reader acceptance.** Earlier design-session records ([November 6](2026-11-06-design-session-record.md), [November 7](2026-11-07-archive-library-and-continue-working-notes.md)), historical [Issue #22](https://github.com/Bibleberry/Bibleberry/issues/22) discussion, and older prototypes remain historical evidence, **not parallel specifications**. Do not reintroduce superseded terminology or features (`Personal Archive`, `Past Teaching Library`, `My Journey`, `Special Collections`, punitive streaks, or compulsory memorization) because they appear in older prose, fixtures, or provisional code. Technical/visual items expressly marked deferred or unresolved in [§12](#12-residual-contradictions-open-boundaries--deferred-decisions) are **not silently approved**.

Bibleberry is **first a continuously publishing Christian teaching ministry**, and also a personal biblical formation experience. Current teaching leads on **Today (Hub)**. Participation records and Scripture Cards complement Alexis's work; they never dictate theological subjects, screen counts, pacing, or compulsory catch-up.

### 1.1 Fourteen retained core principles (November 6–8)

1. **Ministry-first architecture:** Substantive current Christian teaching is the foundation, not gamification.
2. **Nonpunitive participation:** No daily login streaks, attendance resets, mandatory backlogs, rankings, or spiritual-maturity scores.
3. **Permanent ordinary historical teaching:** All ordinary historical daily Challenges remain available in **Library** after publication.
4. **Historical Library:** Past months stay available in the **Library**, distinct from the current month. *(The voluntary 0–3 month Shelf was retired on [December 2](#launch-scope-simplification-december-2-2026).)*
5. **Location-independent credit:** Finishing an authorized Challenge counts identically whether entered from **Today**, **Month Screen**, **Library**, or an authorized external link.
6. **Substantive Scripture Cards:** Thematic discovery completion and full-month completion earn substantive illustrated **Scripture Cards**, not generic certificates or ordinary game badges.
7. **Hybrid achievement visibility:** Monthly discovery goals are visible (title + numeric progress only) inside an active **Month Screen**; **Field Notebook** shows earned Cards only (no wall of gray unearned cards, and no fully surprise-only system).
8. **Single evolving lifetime status:** One calm evolving participation status derived from **distinct** completed Challenges; no accumulating lifetime milestone-badge wall.
9. **Distraction-free teaching reader:** No unrelated achievement pop-ups, award tickers, streaks, or global navigation bars during focused Challenge reading.
10. **Durable, permanent earned records:** Earned Cards, credible earned dates, and distinct completion history are permanent and non-regressive.
11. **Minimal reliable participation records:** Record the minimum reliable facts needed for participation and sync; full append-only event sourcing is not a product requirement.
12. **Independent Saved Scripture:** Readers may save Scripture from anywhere in the app independent of collectible earning; do not turn Bibleberry into a compulsory memorization engine.
13. **Authentic illustrated notebook identity:** Card and Field Notebook identity is grounded in Alexis's authentic illustrated Bible-study notebooks, not a generic gaming-badge aesthetic.
14. **Teaching generates discoveries:** Discoverable themes arise from Alexis's already-prepared Challenges; never add, remove, rearrange, or distort teaching to manufacture rewards or force daily progress.

### 1.2 Responsive orientation & palette-independent design direction

- **Portrait-first across phones and tablets** ([Responsive Layout & Orientation](responsive-layout-and-orientation.md), Nov 5): Phone portrait and tablet portrait are the primary layouts. Tablet landscape preserves the **same centered vertical composition** within a responsive `max-width` and generous side margins (no separate two-column dashboard or novel landscape navigation). Phone landscape must remain functional and accessible; never force orientation lock or fixed-width viewports.
- **Palette-independent UX & semantic tokens** ([Issue #22, Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7049568803)): Consume centralized semantic design tokens (including contrast-safe text, focus, hover, borders, and alerts); never hardcode per-screen colors. Seasonal or manual palettes are **presentation-only** and must never alter Challenge release, teaching, historical availability, participation records, or Alexis's illustrative Card source art.
- **Visual style direction (directional reference only)** ([G09](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058590005)): Contemporary, restrained abstract/wellness-app visual language rather than devotional landscape/nature clichés. Conversation mockups are directional references only—**not** approved final UI, palette values, typography, or production artwork.

---

## 2. Global Navigation, Session Restoration & Routing Model

### 2.1 Approved four-destination global navigation

Bibleberry uses **four persistent primary destinations**, in this exact order ([architectural IA](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7049655352), [presentation](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054326230), [reader-facing labels](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054910521)):

| Order | Approved reader-facing tab label | Architectural destination | Proposed key | Primary responsibility |
|---:|---|---|---|---|
| 1 | **Today** | Current Content | `current-content` | Teaching-first Hub: today's Challenge primary action, compact current Month Screen link, Hub-only combined inline earned-Card announcement, and restrained editorial News affordance. |
| 2 | **Library** | Learning Library | `learning-library` | **Foundations**, **Resources** and **Ministry News** navigation blocks and the newest-first list of available past months ([December 2](#launch-scope-simplification-december-2-2026), [December 3](#navigation-and-interaction-refinement-december-3-2026)). |
| 3 | **Collections** | Personal Collections | `personal-collections` | Collection overview with a small preview of genuinely earned Scripture Cards and distinct entrances to **Field Notebook** (permanent earned-only Cards & lifetime status) and **Saved Scripture** (independent saved passages). |
| 4 | **Settings** (gear icon; replaced **More** on [December 3](#navigation-and-interaction-refinement-december-3-2026)) | Settings & Utilities | `resources-settings` | **Account & Progress**, the inline **Light / Dark / System** appearance control, **About Bibleberry**, **Review Introduction** and **App Tutorial**. |

- **Presentation:** Persistent four-item **bottom navigation bar on phones**, anchored to the bottom of the application viewport with only the content above it scrolling; adapts into a **navigation rail or sidebar** on wider displays using the same four destinations and order.
- **Focused Challenge reading exception:** **Hide primary global navigation during focused Challenge reading** to avoid distractions and accidental departure.
- **Library contents:** The past-month list lives directly on the `Library` landing; there is no separate catalogue destination. The current publication month is reached from `Today`, not listed as a past month.
- **No duplicate data ownership:** Secondary shortcuts (such as a compact News affordance on `Today` or earned-Card access from `Month Screen`) route to the same authoritative content and state; never maintain shadow stores or duplicate feeds.

### 2.2 Screen-responsibility summary

| Surface | Owning responsibility |
|---|---|
| **Today (Hub)** | Current teaching first; direct entry to today's Challenge; compact current Month link; sole surface for combined earned-Card announcements; restrained News shortcut. Not an achievement backlog dashboard. |
| **Month Screen** | Dedicated landing screen for any publication month (current or historical): theme, compact completed/total count, replayable Monthly Introduction, compact progress-first **Monthly Discoveries**, then the continuous vertically scrollable week-by-week agenda ([December 3](#navigation-and-interaction-refinement-december-3-2026)). |
| **Library (past months)** | Newest-first list of every available past publication month on the `Library` landing. Readers open a month's Month Screen and read, resume, finish and earn credit there. |
| **Foundations** | Optional foundational reading (`Foundations` destination first; adaptive `Resume Reading` / `Begin with the First Reading` once content exists). |
| **Resources** | Podcasts and other ministry resources, reached from `Library`. Organization is a later decision. |
| **Field Notebook** | Permanent **earned-only** Scripture Card archive: lifetime status at top, then earned Cards grouped by original publication month, newest first, showing only months with earned Cards. No personal journaling. |
| **Saved Scripture** | App-wide collection of reader-saved passages (recently saved first, Bible-book browser; search deferred), fully independent of Challenges, earned Cards, and mandatory memorization. |
| **Ministry News** | Editorial ministry updates, announcements, and monthly previews (`Library → Ministry News` and the `Today` shortcut open one unified newest-first feed with category filter). Never an achievement notification stream. |
| **Challenge Reader** | Distraction-free, full-screen teaching view with `Exit`, subtle progress bar, visible `Previous`/`Next` + optional swipe, autosave/auto-resume, explicit `Finish`, and `Start from Beginning` on the final screen. |

### 2.3 Launch, in-session restoration & origin-aware return rules

| Event / Transition | Approved behavior |
|---|---|
| **Ordinary fresh app launch** | Opens at **Today** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054393499)), subject to coordinated first-use onboarding ([§8.4](#84-first-use-guidance-app-introduction--guided-app-tutorial-g06)). Preserves all saved Challenge resume positions, completions, earned Cards, Saved Scripture, and appearance preferences. |
| **Selecting a primary tab (in-session)** | Opens that destination's **landing screen** at top scroll, whether or not the tab is already active ([December 3](#navigation-and-interaction-refinement-december-3-2026), superseding the November 20 restoration of the last-opened nested screen). Navigation never alters participation state. |
| **Browser or native `Back`** | Returns through the screens the reader actually visited, restoring their scroll position and focus. This is distinct from tab selection. |
| **Internal Challenge `Exit` or `Finish`** | Returns to the **actual originating in-app context**: Today-origin → `Today`; Month Screen-origin (including months opened from `Library`) → same `Month Screen` with restored per-month calendar scroll position. Updates progress/discoveries silently on non-Hub surfaces. |
| **External Challenge link `Exit` or `Finish`** | Always returns to **Today** ([G04-A](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058152802)), even for a historical Challenge; never fabricates an in-app Month Screen or Library origin from URL metadata. |
| **First-use external Challenge link** | Opens the requested authorized Challenge **immediately before** App Introduction, App Tutorial, or Monthly Introduction ([G04-B](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058228089), [G05](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058247362)), keeping onboarding pending (not marked complete); `Exit`/`Finish` returns to `Today` without an exit onboarding wall. Re-offer the pending App Introduction and App Tutorial on the next ordinary fresh launch ([Nov 24](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7151254061)). |
| **Full Card detail `Back`** | Returns to exact originating Month Screen, Field Notebook gallery, `All Earned Cards`, `View Discoveries`, or search results without altering earned state. |
| **Library → Ministry News, Settings → Introduction / Tutorial `Back` or finish** | Returns to the originating `Library` or `Settings` landing (or the Ministry News list if an article was opened from the feed), preserving scroll/filter context. A restored session never reopens a retired screen; earlier `#/more` links open `Settings`. |

---

## 3. Today (Hub) — Current Teaching & Announcements

### 3.1 Primary current-teaching action & compact Month link

- **When today's released Challenge is available and unfinished** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054509666)): The Hub's primary action opens today's authorized Challenge **directly** (honoring saved resume position if partially read). Do not route through the Month Screen or insert a Monthly Introduction ([G05](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058247362)). Returning on `Exit`/`Finish` goes back to `Today`.
- **After today's Challenge is completed** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054520592)): Keep today's Challenge as the Hub's primary teaching feature with an accurate **Completed** state and prominent **Read Again** action. `Read Again` opens the same Challenge from its beginning in an intentional reread flow without resetting completion, earned dates, discoveries, or lifetime count, and without issuing duplicate awards or announcements.
- **When today's Challenge is unavailable** (no Challenge scheduled for today or not yet server-released) ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054591121)): State neutrally that today's teaching is not available (no missed-day blame, no embargo bypass) and switch the primary action to **Explore This Month**, opening the current Month Screen instead of leaving a disabled dead CTA.
- **Separate compact Current Month link** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052445658)): Always provide a clearly discoverable, compact entry to the dedicated **current Month Screen** on `Today`. Never embed a partial or full calendar grid on `Today`.

### 3.2 Historical continuation (retired December 2, 2026)

`Continue Your Study`, Active Historical Focus and the one-time post-rollover prior-month continuation are retired from launch scope ([December 2](#launch-scope-simplification-december-2-2026)). Aaron explicitly approved removing the G02 offer even though it was independent of the Shelf ([owner decision, December 2](https://github.com/Bibleberry/Bibleberry/pull/532#issuecomment-7358154144)); do not restore it or add a replacement reminder. `Today` shows no historical continuation. Saved reading positions in earlier months never expire: opening that month from `Library` and then the Challenge resumes at the saved position, with normal `Finish` and earning rules.

### 3.3 Hub-exclusive combined inline earned-Card announcements & `New` semantics

- **Immediate award recording, Hub-only announcement:** Qualifying Scripture Cards are issued and durably stored **immediately on explicit `Finish`** regardless of where the Challenge was read (`Today`, `Month Screen`, a month opened from `Library`, or external link). No award pop-ups or partial-progress notices appear during reading or when exiting to non-Hub screens.
- **Dismissible inline announcement on `Today` arrival/return** (Nov 8; [Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054532536)): When the reader enters/returns to `Today` with one or more newly earned, unannounced Cards (including carried across app sessions), show **one combined, dismissible inline announcement** integrated into `Today`—never a blocking modal dialog and never a queue of per-Card pop-ups. Keep it subordinate to today's teaching.
- **`View Discoveries` destination** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054582593)): Selecting `View Discoveries` opens a **focused illustrated gallery containing only the specific newly earned Cards referenced by that announcement** (authentic thumbnails, tapping opens full single-scroll Card view), with a clear **Browse Full Field Notebook** action and Back to `Today`.
- **Distinct state clearing:**
  - **Dismissing/acknowledging** the inline announcement acknowledges that announcement batch once; it never deletes earned Cards or dates, never clears `New Discoveries`, and never marks individual Cards viewed.
  - The **`New Discoveries` indicator** clears when the reader **enters the Field Notebook** (including via the focused `View Discoveries` gallery).
  - Each individual Card's **`New` marker** persists until **that specific full Card view is opened** (whether from `Month Screen`, `View Discoveries`, `Field Notebook`, `All Earned Cards`, or Card search). Seeing a thumbnail preview never clears `New`.
- **No announcement setting at launch** ([December 2](#launch-scope-simplification-december-2-2026)): `Settings` has no toggle and new readers get announcements. A reader who explicitly switched them off in an earlier version keeps that choice: the stored opt-out is honored and never rewritten, and earning, dates, `New Discoveries` and per-Card `New` markers are unaffected.

### 3.4 Ministry News shortcut

The optional `Today` account invitation is retired ([December 2](#launch-scope-simplification-december-2-2026)); `Settings → Account & Progress` stays always reachable and guest use needs no registration.

- **Restrained editorial News affordance:** `Today` retains a compact, restrained entry to authorized Ministry News using the same underlying editorial feed as `Library → Ministry News` (never an achievement notification stream, no fabricated unread counters).

---

## 4. Month Screen, Advance Preview & Monthly Introductions

### 4.1 Calendar structure, states & positioning

The dedicated **Month Screen** governs both the current publication month and every historical publication month (Nov 8; [Nov 20 week-by-week](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052503817), [continuous scroll](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052558998), [direct entry](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052567552), [positioning](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052847416), [weekly agenda panels](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7056523846)):

- **Header & overview:** Displays the publication month's ministry-authored title/theme, current or historical context, a persistent **Read Monthly Introduction** replay link and a compact **completed of total** count (e.g., `18 of 30 Challenges completed`) without its own bordered container ([December 3](#navigation-and-interaction-refinement-december-3-2026)). There is no manual month selector: months are reached from `Today`, `Library` and News previews, and through direct links and Back.
- **Continuously vertically scrollable week-by-week agenda panels:** All weeks of the month appear in chronological order on one continuous scrollable surface (neither a compressed 7-column tile grid nor an ungrouped 30/31-row list, and not a one-week-at-a-time switcher). Each weekly agenda panel displays readable dates, **complete ministry-authored Challenge titles** (with proper wrapping and enlarged-text legibility), and accessible **Completed**, **In progress**, **Continue**, **Coming Soon** and **Unavailable** indicators (text/semantics, never color alone). An ordinary available Challenge carries no badge, and dates omit the year (`Wed, Dec 2`) ([December 3](#navigation-and-interaction-refinement-december-3-2026)). **Continue** marks the most recently active unfinished Challenge as a lightweight automatic bookmark, not a recommendation.
- **Visibility & embargo:** All daily Challenge **titles** for the month are visible from the start of the month, but unreleased Challenge bodies and assets remain inaccessible until each Challenge's server-authorized reader-local release date. Tapping `Coming Soon` must never expose embargoed content or reward art.
- **Direct Challenge entry:** Tapping an available Challenge opens the Challenge reader **immediately** (no preview drawer, expansion, or start confirmation). Unfinished Challenges auto-resume at their saved position; completed Challenges remain revisitable without erasing or double-counting credit.
- **Entry positioning & scroll restoration:**
  - **Fresh entry (current or historical):** Starts at the **top of the Month Screen**, so the header, Introduction, progress and Monthly Discoveries are in view ([December 3](#navigation-and-interaction-refinement-december-3-2026), superseding the earlier current-week positioning).
  - **Return from Challenge:** Returning on `Exit` or `Finish` restores the **prior per-month calendar scroll position** (keyed to that publication month), updating completion and discovery counts silently in place with no toast or award popup.

### 4.2 Monthly Discoveries: goal visible, reward secret

Displayed as a **compact, progress-first list above the week-by-week calendar** ([December 3](#navigation-and-interaction-refinement-december-3-2026); not a prominent collectible-card grid). Reader-facing copy names the discoveries and their progress; it does not describe hidden qualification or update mechanics, with the **full-month completion goal placed last** (Nov 8; [Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7056030998)):

- **Visible from month participation:** Thematic discovery titles and accurate numeric progress (e.g., `Dogs in the Bible — 1 of 3`) are visible once the month begins—no first-earned-card unlock prerequisite.
- **Unearned discovery:** Shows **title and numeric progress only**—untappable, with no Card artwork, silhouette, Scripture text/explanation, teaser, qualifying Challenge list, or map revealing where to find it.
- **Earned discovery:** Displays a modest authentic Card illustration/thumbnail in that compact list and becomes actionable, opening the **full earned Scripture Card directly** without detouring through Field Notebook.
- **Full-month completion Card:** Listed **last** with completed/total progress (`18 of 30 Challenges`). Its Card graphic and text remain hidden until every Challenge in the **finalized** month's roster is finished. Completing all Challenges in the finalized month guarantees every monthly thematic Card plus the full-month Card (no hidden extra tasks).
- **Finish-only silent increments:** Discovery progress increments **only on explicit Challenge `Finish`**. One Challenge may contribute to multiple discoveries or none. Partial progress updates silently without routine notifications.
- **Withheld during advance preview:** Monthly Discovery titles and goals are **never exposed** during advance preview; they appear only once the publication month begins.

### 4.3 Advance preview & Monthly Introduction / Welcome (G05)

- **Advance preview window:** On the **28th of the preceding month** (or **February 27**), the upcoming month becomes visible as an advance preview and may be featured in Ministry News. Preview shows only the upcoming theme, preview introduction screens, and upcoming Challenge titles/dates—withholding the final Welcome screen, Challenge manuscripts, and Monthly Discoveries.
- **Anchored to first intentional Month Screen entry** ([G05](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058247362)):
  - Starting today's Challenge directly from `Today` (including on Day 1) or arriving via an external Challenge link **never** inserts the Monthly Introduction/Welcome ahead of the Challenge and **never** consumes the one-time Month Introduction flag.
  - On a reader's **first intentional visit to a month's Month Screen** (current or historical), present the month's one-time full Introduction ending with **“Welcome to [MONTH'S THEME]”** before entering the calendar (even if the reader already completed Challenges from that month directly via `Today`).
  - A reader who already viewed the advance preview before month start may choose **Skip to Welcome** or replay the full introduction when the month begins.
  - Subsequent Month Screen visits open the calendar directly; the persistent **Read Monthly Introduction** link allows voluntary replay at any time without resetting progress, calendar state, or Cards.
  - The four-screen introduction example is illustrative, not a mandated screen count; editorial copy and artwork remain editorial/design work.

---

## 5. Focused Challenge Reading, Explicit Finish & External Entry

### 5.1 Distraction-free Challenge reader contract

- **Global navigation hidden** during focused Challenge reading ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054326230)). No unrelated achievement pop-ups, streak counters, completion timers, or reward tickers.
- **Reader header** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052549343)): Displays an accessible explicit **Exit** control, a textual screen count (e.g., `Screen 3 of 7`), and a subtle secondary visual progress bar indicating screen position only (never completion, comprehension, or award progress).
- **Reading-page cleanup** (owner commission after Golden Harvest hands-on testing, [#504](https://github.com/Bibleberry/Bibleberry/issues/504), December 2, 2026; amends the header bullet above): the authored teaching governs the page and application controls stay quiet.
  - The visible `Challenge screens` label and `Screen n of N` count are removed. The segmented bar stays and exposes the same position (`Screen n of N`) as its accessible value text.
  - Every screen shows the Challenge's **assigned calendar date** (its calendar slot, never the reader's current date) as a small line at the top. Undated Challenges show no date.
  - Scripture appears where the teaching places it. There is no persistent primary-Scripture panel. The Challenge's focus passage is labeled **Focus Scripture**; when no authored screen carries it, it is shown once on the opening screen so it stays reachable. Ordinary reading shows the biblical reference only, with no translation label (the translation stays in the Scripture metadata; the About section will explain the WEBP choice).
  - The Challenge title and summary appear once, on the opening screen, and the title is not repeated where the opening heading already says it.
  - Save Scripture is a compact bookmark beside the citation. Save Challenge is a restrained text action at the end of the final screen's teaching, before the completion controls. The recurring explanatory note about optional content and revisiting is removed; the behavior it described is unchanged.
- **Screen navigation** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052520346)): Visible, keyboard/touch-accessible **Previous** and **Next** buttons, with **optional horizontal swiping** as a redundant one-screen shortcut. Swipe is never required, must not hijack vertical scroll, text selection, or horizontally scrollable media, and **must never implicitly finish** a Challenge.
- **Seamless `Exit`, autosave & `Start from Beginning`** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052538782)):
  - Explicit `Exit` leaves the reader immediately without an interrupting confirmation modal and returns to the originating context.
  - Reading position persists automatically as the reader advances or goes backward (not only on `Exit`), so reloads or interruptions restore the last reliably saved position. Reopening an unfinished Challenge resumes automatically without a routine Resume vs Start Over prompt.
  - Provide a **Start from Beginning** action that resets only reading position within that Challenge and never deletes completions, earned Cards/dates, or Saved Scripture. It appears only as a secondary action on the **final screen** ([December 2](#launch-scope-simplification-december-2-2026)); opening and intermediate screens do not repeat it.

### 5.2 Explicit `Finish`-only completion

- The final forward control reads **Finish** prominently (not `Next`).
- **Only tapping `Finish` records completion** (and qualifies the Challenge for Monthly Discoveries, full-month completion, and distinct lifetime participation)—no second confirmation screen and no mandatory reading timer.
- Reaching the last screen, swiping, saving Scripture, or exiting without tapping `Finish` leaves the Challenge **unfinished** with its resume position preserved.
- Going backward or rereading a completed Challenge never revokes completion or duplicates distinct credit/awards.
- Optional deeper study blocks, prayers, and reflections remain genuinely optional. Intrinsic completion contracts for all seven Challenge formats remain to be specified without timer-gating.

### 5.3 Authorized external Challenge entry (G04-A & G04-B)

- **Direct arrival (G04-A & G04-B):** A valid, server-authorized external Challenge link (e.g., shared from YouTube, on cold start or warm launch) opens that specific released Challenge directly—without a `Today` or `Month Screen` detour and, for first-time readers, **before** the general App Introduction, Guided App Tutorial, Monthly Introduction, or any account wall ([G04-A](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058152802), [G04-B](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058228089), [G05](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058247362)).
- **Pending onboarding preserved (G04-B):** Opening an externally linked Challenge never silently marks App Introduction or App Tutorial complete (`onboarded` remains pending/deferred). Re-offer each pending experience at the next ordinary fresh launch after external Challenge ingress ([Nov 24](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7151254061)); honor independent skip/replay state.
- **Explicit `Exit` / `Finish` returns to `Today` (G04-A):** Exiting (saving unfinished position) or finishing (recording completion and awards) an externally entered Challenge returns the reader to **Today**—even when the linked Challenge is from a historical publication month—without injecting an exit onboarding wall and without manufacturing an in-app Month Screen/Shelf/Library origin.
  - *Implementation reconciliation note:* Existing R12-2 ingress foundation parses optional serialized `origin` URL parameters; engineering must ensure external Challenge ingress returns to `Today` on `Exit`/`Finish` rather than treating caller-supplied URL `origin` metadata as prior in-app navigation history, while leaving internal Month/Shelf/Library origin return intact.
- **Fail-closed unavailability:** Unreleased, withdrawn, invalid, or unauthorized external links must never leak teaching content or embargo clues; show an accessible neutral unavailable-content state with a clear **Return to Today** action.

---

## 6. Library, Foundations & Resources

### 6.1 Library landing

As decided on [December 2](#launch-scope-simplification-december-2-2026), the **Library** tab opens to one page titled **Library** with, in order:

1. **Foundations** navigation block (opens the Foundations destination, [§6.5](#65-foundations)).
2. **Resources** navigation block (opens the Resources destination, [§6.6](#66-resources)).
3. **Ministry News** navigation block (opens the Ministry News feed, [§8.2](#82-ministry-news-navigation--index); moved from More on [December 3](#navigation-and-interaction-refinement-december-3-2026)).
4. **Past Months:** every available past publication month as one simple chronological list, **newest first**, showing the month and its ministry-authored theme. Selecting a month opens its historical **Month Screen**. More months load on request. Only gateway-authorized months appear; current and future months never do.

- **Empty versus failed:** a catalogue with no past months shows a calm empty state. A failed or unverifiable delivery shows an error with **Try Again** and never looks like an empty catalogue.
- **Reading and credit:** readers open, resume, finish and earn identical completion and Card credit for historical Challenges from these months.

### 6.2–6.4 Shelf, Active Focus, rollover admission and Browse All Months (retired)

The Shelf and everything that depended on it—capacity, `Add to Shelf`, `Keep on Shelf` protection, full-Shelf replacement, `Put Away`, Active Focus, automatic rollover admission and eviction (G03), and the separate `Browse All Months` catalogue with expandable years and month/theme search—are retired from launch scope ([December 2](#launch-scope-simplification-december-2-2026)). Ordinary publication rollover, historical reading progress, interrupted reading positions and completion records are unaffected.

### 6.5 Foundations

- **Overview first** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055735259)): Selecting `Foundations` from `Library` always opens the **Foundations** destination (never auto-launches a lesson). Foundations is optional and non-punitive.
- **Conditional primary reading action** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7056022159)): When a genuine, valid resumable partially read Foundations reading exists, prominently feature **Resume Reading** (opening that reading at its actual saved location); otherwise display **Begin with the First Reading**. All other Foundations resources remain clearly accessible in both states, with safe fallback if a saved reading becomes unavailable. *(Requirement note: Engineering must verify/implement Foundations resumable persistence in scoped work; do not fabricate a resume state.)*
- **Approved interim scope** ([Nov 27](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7210884779), [#319](https://github.com/Bibleberry/Bibleberry/issues/319)): Mount the Library-first overview with truthful empty/unavailable behavior until Alexis supplies approved content. Do not fabricate resources, ordering, resume positions, awards or future `readerGuidance` policy. Actual authorized resource/resume integration remains deferred; the eventual conditional reading-action requirement above is unchanged.

### 6.6 Resources

- `Library → Resources` is the dedicated destination for podcasts and other ministry resources ([December 2](#launch-scope-simplification-december-2-2026)), moved from `More`.
- Until real resources are delivered it shows a plain empty state. Do not fabricate resources, podcast entries or categories; organization is a later decision.

---

## 7. Collections — Field Notebook, Scripture Cards & Saved Scripture

### 7.1 `Collections` landing

Opens as a **collection overview** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7053205179)) featuring a small preview of **genuinely earned** Scripture Cards (or a calm, accurate empty state with no gray silhouettes or unearned placeholders) alongside two distinct, clearly accessible entrances: **Field Notebook** and **Saved Scripture**. Thumbnail previews on this landing do not duplicate award records and never clear a Card's `New` marker.

### 7.2 Field Notebook hierarchy & earned-only collections (G07)

The **Field Notebook** is the permanent, browsable record of **actually earned** Scripture Cards (no personal journaling feature), simplified on [December 2](#launch-scope-simplification-december-2-2026):

1. **Lifetime participation status (top):** one calm count of **distinct** Challenges explicitly finished (no progression bar, streaks, rankings or badges).
2. **Earned Cards by month:** Cards stay filed under their **original publication month**, even when earned later. Months appear newest first and **only when they hold at least one earned Card**; there are no year selectors, twelve-month calendars, or empty or future placeholders. Within a month, Cards render as an illustrated gallery with earned dates.
3. **Other earned categories (G07):** `Foundations & Learning` and `Special Experiences` Cards, when such Cards exist, appear only once earned and never as unearned placeholders.

Card search is deferred. Card identities, qualification rules, award records and the full Card view are unchanged.

### 7.3 Full Scripture Card view & export-only sharing

- **Single continuously scrollable view** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054114898)): Opening any genuinely earned Card displays its authentic illustration, biblical text/reference, full written theological explanation, and earned-date metadata together on **one uninterrupted vertical scroll** (no flip, tab, or extra tap to reach the text). Accessible `Back` returns to exact origin. Seasonal app chrome never recolors source Card illustrations.
- **Accessibility:** Cards are finished graphic-first assets with embedded text; screen readers must receive the meaningful biblical text/explanation alongside concise descriptive alt text for the illustration (not requiring Alexis to author a second exposition).
- **`New` marker clearing:** Opening this full Card view clears that specific Card's `New` marker; gallery thumbnails and search rows never clear it.
- **Sharing restricted to full view** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057361359)): **Share Scripture Card** is offered **only** inside the full earned Card reading view (never on thumbnails or galleries). Exports the **complete existing original earned Card** (illustration + full biblical explanation—never a separate social asset), adding a **simple, subtle text-only `Bibleberry` watermark in the lower-right corner of the exported image at share time only**, leaving the in-app original untouched ([Nov 29](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7257323698)). No logo or separate social artwork is required. Preserve complete original art and biblical explanation, Scripture reference, required attribution, earned-only and rights eligibility; reuse the existing R14-9 implementation for this bounded integration. No screenshot blocking and no attribution promise for reader screenshots.

### 7.4 Saved Scripture

- Independent app-wide collection of reader-saved Scripture passages (saving a passage never counts as Challenge completion, confers a Card, or imposes memorization).
- **Browse and find** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054125640)): Opens by default to **recently saved first** (descending saved date), with separately accessible **browse by Bible book**. Saved Scripture search is deferred ([December 2](#launch-scope-simplification-december-2-2026)). Clear nonpunitive empty states.

---

## 8. Settings, Ministry News, Appearance & First-Use Guidance

<a id="81-more-landing-ministry-first-overview"></a>

### 8.1 `Settings` landing

**Settings** replaced **More** on [December 3](#navigation-and-interaction-refinement-december-3-2026). It is the destination for account management, personal preferences, application information and guidance replay:
- **Account & Progress** (persistent optional account entry)
- **Appearance:** an inline **Light / Dark / System** choice ([§8.3](#83-appearance-preference-model))
- **About Bibleberry**
- **Review Introduction** (replays the 3-screen App Introduction)
- **App Tutorial** (replays the G06 guided spotlight interface tutorial)

`Settings` always opens to this landing. It has no News, no further preferences and no nested settings categories. Earlier `#/more` links open `Settings`. Ministry News moved to `Library` ([§6.1](#61-library-landing)); Podcasts & Resources moved to `Library` earlier ([§6.6](#66-resources)).

### 8.2 Ministry News navigation & index

- **Entry points** ([December 3](#navigation-and-interaction-refinement-december-3-2026)): the **Ministry News** block on `Library` and the restrained shortcut on `Today` open the same feed; `Back` returns to where the reader came from. The More featured item is retired.
- **Unified newest-first index** ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054174247)): `Ministry News` defaults to **one unified newest-first feed** of all authorized published ministry news, with optional category filtering using the existing CMS News taxonomy (`All News`, `Ministry Updates`, `Announcements`, `Monthly Previews` in `src/components/news/newsModel.ts`).
- **Boundaries:** Editorial only (never an earned-Card announcement stream); no fabricated unread badges or per-user read-count bubbles; enforces the authorized News link allowlist and month preview/embargo rules.

### 8.3 Appearance preference model

- **Light, Dark or System** ([December 2](#launch-scope-simplification-december-2-2026)), chosen directly on `Settings`, saved in the device reader profile and applied immediately. **System** follows the device setting and is the default for readers without a saved choice.
- Presentation-only: no effect on content, progress, Cards or Card artwork.
- **Retired:** the separate Appearance & Settings screen, `Follow Bibleberry Seasons`, `Choose My Colors` and all seasonal or manual palettes. A palette choice stored by an earlier version stays in the profile unchanged and is not applied.

### 8.4 First-use guidance: App Introduction & Guided App Tutorial (G06)

Bibleberry distinguishes **four separate onboarding/guidance concepts** that must never be conflated ([G05](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058247362), [G06](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058270243), [G07](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058548963)):

| Concept | Purpose & Scope | Replay Entry | Skippable? | Award-Eligible? |
|---|---|---|---|---|
| **1. App Introduction** (G06) | Existing 3-screen orientation (`WELCOME`, `A GENTLE DAILY RHYTHM`, `OPTIONAL DAILY REMINDER` with reader-controlled reminder choice). | `Settings → Review Introduction` | Yes | **No** |
| **2. Guided App Tutorial** (G06) | Brief spotlight walkthrough of **actually shipped** controls across `Today \| Library \| Collections \| Settings` (generally one logical step per destination). Accessible nonvisual keyboard/screen-reader equivalent, `Next`/`Back`/`Skip`/`Close`, reduced-motion safe, no dead-end spotlights, never points to absent/feature-gated controls or retired `My Journey`/`Archive`. | `Settings → App Tutorial` | **Yes — always skippable** | **No** (never awards a Card, never requires Challenge `Finish`, never increments distinct Challenge count) |
| **3. Monthly Introduction / Welcome** (G05) | Publication-specific month introduction + final `Welcome to [MONTH'S THEME]` screen, shown once on **first intentional Month Screen entry** (with advance-preview `Skip to Welcome`). | `Month Screen → Read Monthly Introduction` | Replayable; `Skip to Welcome` if previewed | **No** |
| **4. CMS Award-Eligible Ministry Teaching (`readerGuidance` / Foundations)** (G07) | Separately authored substantive theological/ministry teaching explicitly designated as award-eligible in CMS/participation contracts. | `Library → Foundations` (or authorized teaching route) | Optional to start; see [§12.1](#12-residual-contradictions-open-boundaries--deferred-decisions) | **Only if explicitly designated eligible**, via explicit `Finish` → filed under **Foundations & Learning** |

- **Ordinary first use (G06):** On a fresh launch with no external content deep link, sequence **App Introduction** followed by **Guided App Tutorial** as two coordinated but independent steps (never interleaved; independent completed/skipped/pending/replay flags). Replaying either from `Settings` returns to `Settings` and never resets reading progress, Cards, Saved Scripture, or preferences, and never prompts account creation.
- **External Challenge ingress (G04-B):** Bypasses both App Introduction and Guided App Tutorial initially so the reader reaches the requested teaching first, leaving both flags pending/deferred without marking either complete. Re-offer the pending App Introduction and App Tutorial at the next ordinary fresh launch after external Challenge ingress ([Nov 24](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7151254061)); retain independent pending/completed/skipped/replay states and do not introduce an onboarding wall on `Exit`/`Finish`.

---

## 9. Security, Release Integrity, Participation & Account Continuity

### 9.1 Server-authoritative release & confidentiality

- **Bibleberry backend/gateway—not Sanity and not the device clock—enforces reader release.** Sanity-published does not equal reader-released.
- Reader-local calendar-day release must be server-authoritative; manipulated client clocks or arbitrary client offsets must never unlock embargoed teaching.
- Reader applications must never query Sanity directly with private credentials or access unfiltered/unpublished Sanity documents.
- **Zero leakage:** Future Challenge bodies, hidden qualifying Challenge lists for Monthly Discoveries, unearned Scripture Card artwork/text, unpublished editorial notes, and withdrawn content must never leak via APIs, search, caches, page source, share previews, media URLs, or error messages.
- Fail closed when authorization cannot be verified; emergency withdrawal suppresses new delivery and dependent unsent notifications without erasing already-earned reader records.

### 9.2 Durable participation, earned dates & Special Experiences

- **Authoritative completion:** Explicit `Finish` only, keyed to stable canonical IDs (`cms:<SanityBaseId>`), idempotent and deduplicated across repeats, rereads, and syncs.
- **Permanent non-regressive records:** Ordinary editorial proofreading, announcement dismissal, or rereading never revokes earned Cards, earned dates, or distinct completions.
- **Credible earned dates:** Publication month (filing location) and actual earned date (discovery date) are stored separately. Duplicate/offline/parallel earning of the same Card collapses to **one** Card retaining the **earliest credible earned date** (never blindly trusting an unverified client clock).
- **Special Experiences** (approved category; **no specific event approved or scheduled**): Optional, advertised, genuinely time-limited events. Tapping `Start` within the event window qualifies the reader for that event's specific grace deadline (e.g., noon the next reader-local day for a one-day event). After close/grace expires, activities are unavailable and never enter the ordinary historical `Library`. Completing all designated required activities (not optional activities) earns the permanent event Card, filed under `Special Experiences` and `All Earned Cards`. No missed-event placeholders.

### 9.3 Optional accounts & verified guest-to-account merges (G08)

- **Registration is optional; guest participation is real participation.** Communicate honestly that unsigned guest records are device/browser-local and may be lost on device change, reinstall, or local-data loss; never imply cloud backup for unsigned guests.
- **Automatic non-destructive merge** (Nov 8):
  - Guest creating a **new account** automatically transfers completions, Saved Scripture, earned Cards/dates, resume positions, and relevant state without resetting or duplicating awards.
  - Guest signing into an **existing account** automatically merges guest records into that account, deduplicating by stable IDs, retaining earliest credible earned dates, and preserving both sides' completions, earned Cards, and Saved Scripture.
  - **Existing-account Shelf precedence (retired from the reader):** the Shelf is retired ([December 2](#launch-scope-simplification-december-2-2026)). The account contract still keeps an existing account's stored Shelf untouched; the reader no longer sends, merges into or displays it. Guest completions, earned Cards and Saved Scripture remain accessible in `Library`/`Collections`.
  - **Partial reading position conflict:** Default to the **furthest valid read position** rather than blind latest timestamp (see [§12.5](#12-residual-contradictions-open-boundaries--deferred-decisions) for current server screen-order contract gap).
- **Post-verified merge confirmation (G08)** ([G08](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058577267)):
  - Display **one brief, calm confirmation** **only after** durable merge/reconciliation has **actually succeeded and been verified** by the backend. Suppress duplicates on rerender, refresh, or retry.
  - Plainly describe actual preserved/combined categories (adapted to data the reader actually had—never hypothetical unused categories).
  - The former Shelf-conflict sentence no longer applies to the reader ([December 2](#launch-scope-simplification-december-2-2026)).
  - Proceed directly into normal signed-in `Today | Library | Collections | Settings` navigation (no conflict-management dashboard or teaching block).
  - **Pending / failed / partial merge:** **Never claim success** before verified persistence. Show a factual pending/error state with safe retry, retain recoverable local guest records until verified handoff, and never duplicate awards.

---

## 10. Consolidated Acceptance Matrix & Verification Baseline (G09)

> **Integrated status (G09):** The UX/IA specification and acceptance matrix are complete. **The single connected R06 prototype/application has NOT been built, exercised end-to-end, or accepted.** Do not convert isolated component passes or this documentation review into an implementation or alpha PASS.

### 10.1 Empty, loading & error state matrix (G09)

Routine empty/loading/error visuals and neutral copy use product-safe defaults without further A/B micro-decisions unless a prototype exposes a genuine product contradiction:

| Surface | Empty / No-eligibility state | Loading / In-progress state | Failure / Unavailable / Partial state |
|---|---|---|---|
| **Today** | Primary CTA opens today's released Challenge, or `Explore This Month` if unavailable. No historical continuation card and no account invitation ([December 2](#launch-scope-simplification-december-2-2026)). | Keep current teaching visually primary; never flash fabricated progress or awards during hydration. | Truthful neutral unavailability message + safe `Explore This Month` where eligible; no disabled dead primary CTA, unearned announcements, forced account wall, or embargo leaks. |
| **Month Screen & Introduction** | Calendar displays actual published titles/dates, Completed/Available/Coming Soon states, and unearned discovery **title + progress only**. Intro triggers only on first intentional Month Screen entry (G05); preview withholds Welcome and discovery titles until month start. | Preserve context and per-month calendar scroll during load/refresh; avoid duplicate Introduction/Welcome; never reset Challenge progress. | Embargoed, withdrawn, unpublished, invalid, or gateway-error routes fail closed with factual state and safe return/retry. Never leak future teaching/art or guess unavailable dates. |
| **Library** | `Foundations` and `Resources` blocks always show. No past months → calm empty state, distinct from “more pages may load.” | Return from a month restores scroll; earlier pages reload through the gateway. | A failed or unverifiable catalogue delivery shows an error with `Try Again` (never an empty state); a failed later page keeps earlier rows. |
| **Collections & Field Notebook** | No earned Cards: calm explanation of earning with **no** locked gray silhouettes, empty `Foundations & Learning` or `Special Experiences` entries, or invented counts. `Saved Scripture` has its own independent truthful empty state. | Never display earned status before durable award projection; preserve scroll context and return focus. | Missing/broken image for a genuinely earned Card keeps the honest earned record with clear unavailable-art text (no invented art/Bible text). Never leak unearned Cards or clear `New` from thumbnail scrolling. |
| **Settings, News & Preferences** | No published News or empty filter result shows calm guidance (no fabricated headlines/podcasts/events). | Preserve active News filter, open article, return context, and the Light/Dark/System choice during load. | News request errors offer `Retry` and safe `Back` (never raw API internals, and never silently presented as “nothing published”). Replaying Intro/Tutorial never loses reader data. |
| **App Introduction & Spotlight Tutorial** | Never point a spotlight to an absent or feature-gated control; maintain independent completed/skipped/pending/replay flags. Ordinary first use sequences Intro → Tutorial; external Challenge ingress defers both (G04-B). | Transition cleanly without resetting participation; skippable accessible steps, focus management, and reduced-motion support; `More` replay returns to `More`. | Missing target, resize, keyboard, or screen-reader mode provides readable nonvisual guidance, `Skip`/`Close`, and safe recovery (no dead-end spotlight). **Interface tour awards no Cards.** |
| **Account & Guest Continuity** | Guest mode works without sign-in; honestly disclose device-local loss limits and never imply cloud backup for unsigned guests. | Distinguish authenticating, transferring, reconciling, and verified completion—**no success claim before verified durable merge**. Preserve earliest credible earned dates and any stored account data. | Failed/partial merge gives truthful status + safe retry, preserves guest/account records without duplicate awards. G08 one-time confirmation only after verified success. |
| **App-wide Fallback** | Treat a state as empty only after authoritative data confirms zero results. | Accessible status, no blocking decorative spinners; long loads remain navigable or offer safe exit; no fake counts. | Invalid/unauthorized/withdrawn external links fail closed with `Return to Today` (no raw internals or embargo clues); errors offer safe `Back`/`Retry` without data loss. Online-first scope does not promise unsynced offline survival across all failures. |

### 10.2 Whole-application acceptance journeys (G09)

Run **one connected R06 candidate build/prototype** using clearly marked synthetic month, Card, and (where conditionally enabled) account fixtures to verify all eight integrated journeys end-to-end:

1. **First-use normal guest:** Fresh launch → App Introduction → short skippable four-destination Guided App Tutorial → `Today` → today's Challenge → seamless `Exit` / automatic resume / final-screen `Start from Beginning` / explicit `Finish` → `Today`. Verify Finish-only completion and independent pending/skip/replay states.
2. **First-use external Challenge:** Authorized external Challenge deep link opens released teaching *before* App Introduction, App Tutorial, and Monthly Introduction; `Exit`/`Finish` → `Today`; pending onboarding stays accurate and pending experiences are re-offered on the next ordinary fresh launch; unavailable/embargoed link fails closed with `Return to Today`; cold and warm launches behave consistently.
3. **Current month & advance preview:** `Today` → first intentional `Month Screen` entry (one-time full Introduction + Welcome) → continuous weekly agenda → direct available Challenge → `Finish` → same Month Screen & scroll; later Month entry skips intro; `Read Monthly Introduction` replays safely; preceding-28th / Feb 27 preview withholds Welcome, embargoed bodies, and Monthly Discoveries until month start (with `Skip to Welcome`).
4. **Historical continuity & rollover:** After a month rollover the previous month appears in `Library`; an interrupted Challenge from it resumes at its saved position when opened from that Month Screen; `Today` shows no historical continuation ([December 2](#launch-scope-simplification-december-2-2026)).
5. **Library:** `Foundations` and `Resources` destinations and `Back`; newest-first past months with load-more and return; empty versus failed catalogue; opening a past month, reading, resuming and finishing with full completion and Card credit.
6. **Earned collections & Saved Scripture:** `Finish` genuine teaching → silent Month Screen discovery progress + Hub-only combined inline Card announcement → `View Discoveries` focused gallery + `Browse Full Field Notebook`; Month Screen direct earned-Card viewer; Field Notebook lifetime status and earned Cards grouped by publication month (only months with earned Cards), conditional `Foundations & Learning` and event-grouped `Special Experiences` visibility, full single-scroll Card view, full-view-only `Share` with subtle lower-right text-only `Bibleberry` export watermark, full original Card and required attribution, broken-art fallback, `New Discoveries` / per-Card `New` clearing; independent `Saved Scripture` (recent-first, Bible-book browse). Zero unearned art, phantom awards, or duplicates.
7. **Settings, News, Appearance & Replay** ([December 3](#navigation-and-interaction-refinement-december-3-2026)): `Library → Ministry News` (and the `Today` shortcut) → unified newest-first feed + category filters + empty/error/retry → article → `Back`; `Settings` offers no News; earlier `#/more` links open `Settings`; Light / Dark / System applied and persisted (System default); `Settings → Review Introduction` and `Settings → App Tutorial` independent replay/return with zero data loss; `Settings → Account & Progress` always reachable.
8. **Accounts (conditional on account-enabled scope):** In an account-enabled candidate or dedicated post-guest-alpha gate, verify automatic guest → new/existing account merge, G08 verified-success one-time confirmation, and failure/retry with no false success claim. **Do not fabricate a live auth demo in a guest-only internal alpha.**

### 10.3 Cross-cutting criteria & acceptance blockers (G09)

- **Accessibility & responsive devices:** Verify at **320px** narrow phone and **375px** standard phone, **200% text / large-text reflow**, adequate touch targets, visible keyboard focus, screen-reader labels and status announcements, `prefers-reduced-motion`, focus restoration from overlays/viewers, horizontal swipe never required for Challenge reading, portrait-first phone/tablet plus centered tablet-landscape composition. Real physical low-end Android remains an explicit later supported-device launch gate ([Issue #37](https://github.com/Bibleberry/Bibleberry/issues/37)).
- **Navigation integrity:** Exact tab order `Today | Library | Collections | Settings`; ordinary cold launch → `Today`; primary navigation anchored with no document scroll past it at any width; selecting any primary tab opens its landing at the top, while browser/native Back restores visited screens with their scroll and focus ([December 3](#navigation-and-interaction-refinement-december-3-2026)); a newly opened Month Screen starts at its top and Challenge `Exit`/`Finish` restores its position; Challenge reader hides global navigation; OS/browser Back and `Exit`/`Finish` never lose state, duplicate visits, or trigger Card announcements outside `Today`.
- **Release, integrity & privacy:** Zero future Challenge body / Card art / qualifying-list leakage; neutral not-found vs embargo privacy; no direct reader Sanity calls; no duplicate Finish/awards; earliest credible earned date preserved across merges; honest guest/online-first limitations.
- **Hard acceptance blockers:** Wrong destination/tab architecture; unintentional loss of reading/participation progress; leakage of unreleased or unearned content/art; false merge-success claim; unskippable or dead-end tutorial/spotlight; inaccessible essential controls; duplicate earned awards; inability to `Exit` or `Finish` a released Challenge.
- **Non-blocking visual/editorial refinements (unless breaking readability, truth, or navigation):** Spacing, typography tuning, card radii, spinner shapes, illustration refinements, final color palettes, and exact neutral empty/error microcopy.

### 10.4 Evidence-backed disposition: Approved vs Isolated vs Unverified vs Conditional Alpha Scope

| Classification | Status | Scope & Authoritative Evidence |
|---|---|---|
| **1. Approved product & UX specification** | **OWNER APPROVED** | November 5 orientation, November 6–8 core reader/Month Screen/Notebook/account rules, November 20–21 R06 decisions, G01–G08, and G09 acceptance matrix ([Issue #22](https://github.com/Bibleberry/Bibleberry/issues/22)). *Product approval is not build completion.* |
| **2. Existing isolated / component verification** | **PASS (isolated / legacy shell only)** | Existing merged modules verified in isolation or behind `VITE_ENABLE_*` flags on the legacy `Today \| Foundations \| Archive \| More` shell—**not** whole-app R06 acceptance: [R08-4 Shelf surface](../testing/r08-4-shelf-reader-surface.md); [R08-2 Historical Library catalogue](../testing/r08-2-historical-library-catalogue.md); [R14-7 Field Notebook](../testing/r14-7-field-notebook.md) (monthly only; lacks `Foundations & Learning` & `Special Experiences`); [R08A-6 Month Screen](../testing/r08a-6-month-screen-verification.md) (provisional layout; live full-month staging pending); [R11-2 News shell](../testing/r11-2-news-app-shell.md) & [R05-UI-1 controlled shell](../testing/r05-ui-1-controlled-app-shell-integration.md) (legacy tabs); [R12-3 onboarding](../testing/r12-3-replayable-onboarding.md) & [More replay](../testing/r12-replay-more-integration.md) (3-screen Intro only; no G06 spotlight tour); [R12-2 deep-link ingress](../testing/r12-2-external-deep-link-ingress.md) (parser/auth foundation only; lacks platform ingress & G04 routing); single-Challenge R05 private staging ([Issue #63](https://github.com/Bibleberry/Bibleberry/issues/63)); real-*local* Supabase account continuity ([PR #249](https://github.com/Bibleberry/Bibleberry/pull/249)). |
| **3. Integrated evidence still required** | **NOT VERIFIED** | Single connected R06 prototype/build exercising all 8 G09 journeys on `Today \| Library \| Collections \| More` (**A1/A4**); live end-to-end monthly editorial rehearsal in private Sanity `staging` (**A2**); live full-month staging gateway preview/local-day release/negative embargo acceptance (**A3**); hosted Supabase OTP/sync & private verifier (**A6/A7** for authenticated beta/launch); physical iOS & low-end Android device qualification (**A8** / [#37](https://github.com/Bibleberry/Bibleberry/issues/37)); full alpha operations/rollback verification (**A10**). See [Internal Alpha Readiness](../project/internal-alpha-readiness.md). |
| **4. First-internal-alpha scope boundary** | **OWNER SCOPE DECIDED (Nov 20 — #260)** | Approved in [Roosting Falcon #260](https://github.com/Bibleberry/Bibleberry/issues/260#issuecomment-7042529764) (**not** an Alpha Go): **A8** Access-protected web app first (Cloudflare Access staging); **A6** Local guest-only participation with explicit device-local disclosure; **A5** Manual Sanity Studio authoring on private `staging` dataset (synthetic/approved content; BerryMark retained for longer-term workflow); **A7** Hosted account Card verifier excluded from guest-only first alpha, **NOT VERIFIED** and **not waived** for authenticated beta/public release. |

---

## 11. Terminology Reconciliation & Supersession Register

> **December 2, 2026:** Entries below about the Shelf, Active Focus, `Continue Your Study`, G02/G03, `Browse All Months`, Library, Card or Saved Scripture search, palettes and the Today account invitation are historical. Those features are retired from launch scope; see [Launch scope simplification](#launch-scope-simplification-december-2-2026).

> **December 3, 2026:** Entries below that name **More**, the More featured News item, tab-selection restoration of nested screens, current-week Month entry or the manual month selector are superseded by [Navigation and interaction refinement](#navigation-and-interaction-refinement-december-3-2026): **Settings** replaces More, Ministry News lives in Library, and tab selection opens the landing.

| Legacy / Conflicting Term or Proposal | Binding Authoritative Direction | Authority |
|---|---|---|
| `Personal Archive` / `Past Teaching Library` / standalone `Archive` global tab | **Shelf** (0–3 historical months on `Library` landing) and **Library** (`Library` tab + `Browse All Months` complete historical catalogue); current month separate on `Today`. | Nov 8; Nov 20 ([tabs](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054910521), [Library](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055148930)) |
| `My Journey` destination (old streaks, red `3 new` badges, combined Archive/Foundations/achievements hub) | **Retired.** Responsibilities cleanly split across **Library** (Shelf, Browse All Months, Foundations) and **Collections** (earned-only **Field Notebook** + independent **Saved Scripture**). No fabricated unread-count bubbles. | Nov 8; Nov 19–20 ([#22](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7049655352)) |
| Legacy `Today \| Foundations \| Archive \| More` shell | Superseded by **`Today \| Library \| Collections \| More`**, now **`… \| Settings`** ([December 3](#navigation-and-interaction-refinement-december-3-2026)) (bottom nav on phones, rail/sidebar on wide displays, hidden in focused Challenge reading). | Nov 20 ([nav](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054326230), [labels](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054910521)) |
| `Special Collections` grouping tutorial, Foundation, and Special Experience Cards together (Nov 9 CMS architecture) | **Superseded.** Field Notebook keeps **Foundations & Learning** (permanently earnable eligible teaching Cards) and **Special Experiences** (time-limited event Cards, grouped by event) as **two separate earned-only entries**—no parent `Special Collections` destination. | [G07](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058548963) |
| Ambiguous single `tutorial` concept with "no exit path after entry without Finish" (Nov 9 CMS §7.4) | **Reconciled:** (1) **App Introduction** (`Settings → Review Introduction`, formerly More, 3 screens, skippable, no Cards); (2) **Guided App Tutorial** (`Settings → App Tutorial`, G06 skippable UI spotlight tour, **awards no Cards**, never traps reader); (3) **CMS award-eligible ministry teaching** (`readerGuidance` / Foundations, optional, `Finish`-gated for permanent Card under `Foundations & Learning`). Legacy no-exit rule **must never apply** to #1 or #2. | [G06](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058270243), [G07](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058548963) |
| `All Earned Cards` split into two sub-sections (Nov 7 notes / `gamification-and-achievements.md`) | **One unified illustrated thumbnail grid** across all earned sources (monthly, `Foundations & Learning`, `Special Experiences`), ordered by persisted credible **actual earned date descending**. Source-specific views live separately on Field Notebook overview. | Nov 20 ([order](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057390504), [grid](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057395219)), [G07](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058548963) |
| "When a focus month is finished, Hub may suggest the next active unfinished month" (Nov 8 §6) | **Superseded by G01:** Keep completed Active Focus intact; Today's compact entry reads **Review This Month** and opens that Month Screen. No automatic fallback to a different Shelf month. | [G01](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057874403) |
| Raw-recency Shelf eviction or evicting an unprotected auto-admitted Active Focus | Protect permanently **Kept / reader-selected** months **and** temporarily protect the currently selected **Active Focus** from automatic rollover eviction (G03). Replace oldest unprotected, non-active-focus auto-admitted month only. | Nov 8; [G03](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058107372) |
| External Challenge link trusting URL `origin` parameter or routing to historical Month Screen | External Challenge ingress opens directly (before onboarding on first use per G04-B) and returns to **Today** on explicit `Exit` or `Finish` (G04-A). | [G04-A](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058152802), [G04-B](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058228089) |
| First-earned-card gate before showing Monthly Discoveries; gray unearned Card silhouettes; qualifying Challenge map; generic full-month certificate | Monthly Discoveries visible on active Month Screen from start (title + numeric progress only, untappable, no art/text/Challenge map); full-month reward is a substantive illustrated Scripture Card placed last. | Nov 8; Nov 20 ([discoveries](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7056030998)) |
| Automatic completion on reaching final screen; immediate post-Challenge award pop-up; blocking modal Hub celebration | Explicit **`Finish`-only** completion; silent non-Hub updates; **Hub-only combined dismissible inline announcement** with focused `View Discoveries` gallery. | Nov 8; Nov 20 ([inline](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054532536), [View Discoveries](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054582593)) |
| Unspecified guest invitation threshold/re-prompting; silent vs conflict-wizard account merge | Guest `Today` invitation eligible after **3 distinct finished Challenges**, permanently suppressed on explicit dismissal (`More` always open); automatic non-destructive merge followed by **G08 single brief post-verified confirmation** (conditional Shelf-conflict sentence). | Nov 20 ([invite](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057531825), [dismiss](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057623869)), [G08](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058577267) |

---

## 12. Residual Contradictions, Open Boundaries & Deferred Decisions

> **December 2, 2026:** Entries below about the Shelf, Active Focus, `Continue Your Study`, G02/G03, `Browse All Months`, Library, Card or Saved Scripture search, palettes and the Today account invitation are historical. Those features are retired from launch scope; see [Launch scope simplification](#launch-scope-simplification-december-2-2026).

Unless explicitly marked resolved, items below **cannot be resolved unilaterally from recorded owner authority** and must not be silently decided in code. Escalate genuine product contradictions to Aaron; handle routine implementation details through scoped technical/prototype review.

### 12.1 Genuine residual contradictions & contract gaps requiring owner or cross-spec reconciliation

1. **Future CMS-authored award-eligible `readerGuidance` exit contract:** November 9 CMS Architecture (§7.4, Appendix A #8) states that once a reader enters a CMS-authored ministry tutorial, *"there is no exit path that bypasses the final `Finish` action."* G07 explicitly forbids applying that rule to the skippable G06 interface `App Tutorial` and three-screen `App Introduction`, but does **not** explicitly state whether a future CMS-authored award-eligible `readerGuidance` teaching item should retain "no exit after entry" or adopt the November 20 teaching-Challenge contract (seamless `Exit` with saved unfinished position + `Finish`-only award). **Resolve with Aaron before implementing `readerGuidance` reader flow.**
2. **Resolved — first-use onboarding re-offer trigger after G04-B external link:** [November 24 owner decision](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7151254061) settles the timing: re-offer pending App Introduction and App Tutorial at the next ordinary fresh launch after external Challenge ingress. See §5.3 and §8.4. This does not imply integrated verification.
3. **Catalogue search scope (R06) vs broader future CMS search (Phase 06):** November 20 ([Comments 42–43](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055714307)) scopes `Library → Browse All Months` search strictly to published month names and teaching themes, whereas November 9 CMS Architecture (§4.5, §8.2, Decision #53) envisions future secure full-text/keyword search across released Challenges, News, and Resources. **R06 / internal alpha uses the narrow surface-specific searches only** (month/theme in `Library`, earned metadata in `Field Notebook`, reference/book in `Saved Scripture`); any future cross-content Phase 06 search entry requires a separate UX decision.
4. **Non-Challenge direct external deep links & external-app OS Back:** G04-A governs explicit `Exit`/`Finish` on external **Challenge** links (`→ Today`), and explicitly leaves undecided (a) how a direct external link to a **Month Screen** returns and (b) whether system/browser Back at an external-app entry boundary should exit Bibleberry to the referring app (follow platform conventions and verify in prototype; escalate only real conflicts).
5. **Multi-device partial reading position merge (`furthest position` vs server screen order):** Product rules (Nov 8 §8, G08) specify defaulting conflicting partial Challenge positions to the **furthest valid position**, whereas the current local account transaction contract ([R13-TX1](../architecture/r13-tx1-account-transaction-backend.md)) notes that no trusted screen-order table exists server-side and therefore preserves the account position with `unresolved_conflict = true` (`undecidableReadingPosition`). Reconcile with an authoritative screen-order lookup before hosted multi-device sync acceptance.
6. **Sanity `scriptureCard.cardCategory` `"tutorial"` metadata & Studio grouping:** Existing Sanity schema (`studio/schemaTypes/documents/scriptureCard.ts`) defines `cardCategory` values `monthlyThematic`, `monthlyFull`, `foundation`, `tutorial`, `specialExperience` as **organizational metadata only**, and `studio/structure.ts` groups `foundation`, `tutorial`, and `specialExperience` together. Before implementing Field Notebook's G07 collections, reconcile naming/mapping so award-eligible `foundation` and substantive ministry-teaching `tutorial` Cards project to **Foundations & Learning**, `specialExperience` projects strictly to **Special Experiences**, and CMS card existence never implies reader-earned status.

### 12.2 Explicitly deferred visual, editorial & technical items (not yet approved)

The November 24 G02 consumption and tie-break decision (§3.2) and November 29 export watermark decision (§7.3) are resolved, not deferred. The November 27 Foundations/appearance decisions (§6.5, §8.3) authorize bounded interim behavior only; the remaining content, palette and related technical decisions below remain open.

- **Visual / editorial deferred:** Final color palette values, approved seasonal palette list and liturgical/civil season schedule dates, light/dark/system interaction with seasonal palettes, tab/action iconography, final Card artwork and thumbnail aspect ratios, monthly introduction copy/artwork/screen count, lifetime participation status tier names/thresholds/copy, Foundations resource ordering, and exact neutral empty/loading/error copy.
- **Interaction / edge-case follow-ups:** Whether a reader can unprotect a `Kept on Shelf` month without `Put Away` ([Nov 20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057337055)); completed-Challenge reread entry position when opened from Month Screen (vs Hub `Read Again` starting from beginning); within-collection grouping inside `Foundations & Learning` and group/card ordering inside `Special Experiences`.
- **Technical contracts & launch gates:** Intrinsic `Finish` contracts for all seven Challenge formats; Foundations resumable position storage; verified hosted Supabase auth/OTP/sync and private Card verifier; native iOS/Android packaging, secure token storage, and physical low-end Android performance qualification ([Issue #37](https://github.com/Bibleberry/Bibleberry/issues/37)); production backups/restore and monitoring.
- **Explicitly NOT approved:** Any specific Special Experience event or schedule; forced memorization engine; Field Notebook journaling; compulsory missed-day catch-up; separate social-share Card graphics; full append-only event sourcing; broad Quiet Reading mode beyond announcement opt-out; real-day consecutive consistency acknowledgments (exploratory only); or any redesign of Alexis's teaching for gamification.

---

## 13. Decision Traceability Index

> **December 2, 2026:** Entries below about the Shelf, Active Focus, `Continue Your Study`, G02/G03, `Browse All Months`, Library, Card or Saved Scripture search, palettes and the Today account invitation are historical. Those features are retired from launch scope; see [Launch scope simplification](#launch-scope-simplification-december-2-2026).

| Decision / Topic | Issue Reference | Consolidated Section(s) |
|---|---|---|
| Portrait-first phone/tablet & centered tablet-landscape UX | [Nov 5](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-6669088153) | §1.2, §10.3 |
| Core reader experience, 14 principles, Month Screen, Shelf/Library, Field Notebook, Finish, Hub announcements, accounts, Special Experiences | Nov 8 (this file) | §§1–9, §11 |
| First-internal-alpha scope boundary (A5 manual Studio `staging`, A6 guest-only local, A8 protected web, A7 out of guest alpha) | [#260 Nov 20](https://github.com/Bibleberry/Bibleberry/issues/260#issuecomment-7042529764) | §10.4 |
| Palette-independent UX, semantic tokens & seasonal capability | [Nov 20 #05](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7049568803) | §1.2, §8.3 |
| Four-destination architectural IA, presentation, tab restoration, fresh launch, reader-facing tab labels (`Today \| Library \| Collections \| More`) | [Nov 20 #06](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7049655352), [#30](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054326230), [#31](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054335734), [#32](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054393499), [#38](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054910521) | §2.1, §2.3 |
| Appearance modes (`Follow Bibleberry Seasons` default vs `Choose My Colors`) | [Nov 20 #07](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052411448), [#29](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054315386) | §8.3 |
| Hub compact Month entry, primary Challenge action, `Read Again` after completion, `Explore This Month` fallback | [Nov 20 #08](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052445658), [#33](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054509666), [#34](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054520592), [#37](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054591121) | §3.1 |
| Hub inline dismissible earned-Card announcement & `View Discoveries` focused gallery | [Nov 20 #35](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054532536), [#36](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054582593) | §3.3 |
| Guest account invitation on `Today`: dismissible, 3 distinct Challenges, permanent suppression | [Nov 20 #61](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057461497), [#62](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057531825), [#63](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057623869) | §3.4 |
| Today `Continue Your Study` placement directly below primary teaching & direct resume | [Nov 20 #64](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057629706), [Nov 21 #65](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057646134) | §3.2 |
| Month Screen: continuous scrollable week-by-week agenda panels, direct Challenge entry, positioning/scroll restoration, compact progress-first Monthly Discoveries | [Nov 20 #09](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052503817), [#13](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052558998), [#14](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052567552), [#15](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052847416), [#46](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7056030998), [#47](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7056523846) | §4.1, §4.2 |
| Challenge reader: `Previous`/`Next` + optional swipe, seamless `Exit` + autosave/resume + `Start from Beginning`, header (`Exit` + screen count + subtle bar) | [Nov 20 #10](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052520346), [#11](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052538782), [#12](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052549343) | §5.1, §5.2 |
| Library & Shelf: Shelf-centered landing, welcoming empty Shelf, editorial cards, `Add to Shelf` (dual entry), full-Shelf chooser, Active Focus visible/clear/ordering, `Keep on Shelf` → `Kept on Shelf`, Put Away Active Focus prompt | [Nov 20 #16](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052860761), [#17](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7052980820), [#18](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7053133391), [#19](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7053182477), [#20](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7053192149), [#48](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7056639042), [#49](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057053948), [#50](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057331278), [#51](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057337055), [#52](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057349222) | §6.1, §6.2 |
| Historical catalogue (`Browse All Months`): dedicated screen, expandable years, compact month/theme rows, month/theme search, unified newest-first results | [Nov 20 #39](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055148930), [#40](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055164443), [#41](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055197075), [#42](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055714307), [#43](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055721055) | §6.4 |
| Foundations: overview first, conditional primary `Resume Reading` vs `Begin with the First Reading` | [Nov 20 #44](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7055735259), [#45](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7056022159) | §6.5 |
| Collections, Field Notebook, Cards & Saved Scripture: overview preview, year/month default, monthly illustrated gallery, single-scroll full Card, full-view-only Share, top lifetime status, `Search Your Cards` illustrated rows, `All Earned Cards` newest-earned-first thumbnail grid, earned-only event-grouped `Special Experiences`, Saved Scripture recent-first + book + search | [Nov 20 #21](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7053205179), [#22](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7053308787), [#23](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054099540), [#24](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054114898), [#25](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054125640), [#53](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057361359), [#54](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057367015), [#55](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057378732), [#56](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057383873), [#57](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057390504), [#58](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057395219), [#59](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057435289), [#60](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057441039) | §7.1–§7.4 |
| More & Ministry News: ministry-first landing, featured item direct open + `View All News`, unified newest-first feed with existing CMS category filter | [Nov 20 #26](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054142361), [#27](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054151165), [#28](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7054174247) | §8.1, §8.2 |
| **G01** — Today historical continuation fallback to Active Focus Month Screen (`Review This Month` if completed) | [G01](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7057874403) | §3.2, §11 |
| **G02** — One-time post-rollover continuation of interrupted prior-month Challenge (subordinate to Active Focus) | [G02](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058052799) | §3.2, §12.2 |
| **G03** — Active historical focus temporarily protected from automatic Shelf rollover eviction | [G03](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058107372) | §6.3, §11 |
| **G04-A** — External Challenge links return to `Today` on explicit `Exit` / `Finish` | [G04-A](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058152802) | §2.3, §5.3, §11, §12.1 |
| **G04-B** — First-use external Challenge link opens requested teaching before onboarding (onboarding stays pending) | [G04-B](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058228089) | §2.3, §5.3, §8.4, §12.1 |
| **G05** — Monthly Introduction opens on first intentional Month Screen visit, not before direct Challenge | [G05](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058247362) | §3.1, §4.3, §8.4 |
| **G06** — Separate App Introduction (`Review Introduction`) and skippable Guided App Tutorial (`App Tutorial`), coordinated at ordinary first use | [G06](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058270243) | §8.4, §11, §12.1 |
| **G07** — Separate earned `Foundations & Learning` Cards from `Special Experiences` (no `Special Collections`; skippable UI tour earns no Cards) | [G07](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058548963) | §7.2, §8.4, §11, §12.1 |
| **G08** — Single brief post-verified guest-to-account merge confirmation (conditional Shelf-conflict sentence) | [G08](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058577267) | §9.3, §11 |
| **G09** — Consolidated empty/loading/error state matrix, 8 whole-application acceptance journeys, cross-cutting criteria & evidence disposition | [G09](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7058590005) | §1.2, §10.1–§10.4 |
| **G02/G04-B/G06 resolution** — consume rollover on successful presentation; most recently interrupted valid Challenge; re-offer pending onboarding on next ordinary fresh launch | [Nov 24](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7151254061) | §2.3, §3.2, §5.3, §8.4, §10.2, §12 |
| **Bounded interim scope** — truthful Foundations overview and appearance preference persistence without invented content/palettes | [Nov 27](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7210884779) | §6.5, §8.3, §10.2, §12.2 |
| **Card export watermark** — subtle text-only Bibleberry lower-right, export only | [Nov 29](https://github.com/Bibleberry/Bibleberry/issues/22#issuecomment-7257323698) | §7.3, §10.2, §12.2 |

**Change control:** Amend this specification only through documentation PRs that Aaron Waid merges. Implementation follows an owner commission under the [AI Development Protocol](../ai-development-protocol.md): branch, PR, verification evidence and owner merge. Where the December 1, 2026 owner decisions on [#504](https://github.com/Bibleberry/Bibleberry/issues/504) conflict with this specification, those decisions govern until the text is reconciled.
