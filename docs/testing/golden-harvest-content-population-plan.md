# Golden Harvest · Content Population Plan for Hands-On Reader Testing

[Ivory Juniper #506](https://github.com/Bibleberry/Bibleberry/issues/506) (this assessment) · [Golden Harvest #504](https://github.com/Bibleberry/Bibleberry/issues/504) (the content objective it serves)

| | |
| --- | --- |
| **Status** | Research and planning record. It recommends; it does not authorize. No content was generated, no Sanity request was made with credentials and nothing was written to any service. |
| **Inspected baseline** | Accepted `main` [`dae1f8aa5be028c9acee69523697a7294290f13d`](https://github.com/Bibleberry/Bibleberry/tree/dae1f8aa5be028c9acee69523697a7294290f13d), verified 2026-12-01 ET. Recheck before acting. |
| **Authority** | Aaron decides every item in [§8](#8-decisions-and-next-actions). Alexis keeps theological, editorial and ministry-facing visual authority. Dev owns any engineering scope and dispatch. Review dispositions PRs. Admin coordinates hands-on testing. |
| **Content status** | Everything this plan describes is **representative test-only content**. It is not Bibleberry teaching, it is not Alexis's work, and nothing in it is approved by her. |

---

## 1. Executive recommendation

### 1.1 The recommendation in brief

1. **Populate the existing private `staging` dataset with generated, schema-shaped JSON.** Use one current month (December 2026) and three historical months (September to November 2026). The reader gets them through the unchanged release gateway. No app-side corpus, no new dataset, no alternative gateway.
2. **Start with one complete vertical slice: December 2026.** That is 31 deliberately different Challenges, the month introduction and Welcome, three thematic discoveries plus the full-month Card (four Cards with original artwork), and four News articles. December is the only month that is current right now. If it lands in the first week of December, Aaron gets three or more weeks of natural daily releases, earned Cards and the 1 January rollover without any clock manipulation.
3. **Then add history, then edges:** November and October (Library, Shelf, historical credit, prior-month continuation), then September with a formal roster amendment and other edge cases. February 2027 is optional and depends on the January decision (D7).
4. **Validate offline before any write, write create-only, read back, then smoke the gateway.** Three validation layers exist in the repository today: Studio schema validation, gateway projection and award evaluation, and the readiness evaluator. They need wrapping into one corpus validator. The closest approved write mechanism is the guarded, create-only [`scripts/staging-fixtures.ts`](../../scripts/staging-fixtures.ts) from #63. It should be generalized into a manifest-driven importer (proposed engineering scope E1).

### 1.2 Blockers that must be resolved first

These come from the code, not from caution.

| # | Blocker | Evidence | What resolves it |
| --- | --- | --- | --- |
| **B1** | **Every Challenge needs `editorialReview.adaptationReviewed == true`, and every comparison, visual-cards, sequence, reflection and optional-study block needs `reviewStatus == "approved"`. Otherwise the gateway serves nothing.** In Studio the approval option is labelled "Approved by Alexis", and validation says "Alexis must review the adapted Challenge before publication". | [`src/gateway/query.ts` `DUAL_PATH_RELEASE_FILTER_GROQ`](../../src/gateway/query.ts), [`projection.ts` `validateScreenBlocks`](../../src/gateway/projection.ts), [`mapChallenge.ts`](../../src/cms/sanity/mapChallenge.ts) (`adaptationReviewed: z.literal(true)`, `reviewStatus: z.literal('approved')`), [`challenge.ts`](../../studio/schemaTypes/documents/challenge.ts), [`fields.ts`](../../studio/schemaTypes/fields.ts). Months, Cards and News already accept `reviewerRole: "technical_synthetic"`. Challenges have no reviewer role. | **Decision D1** ([§8](#8-decisions-and-next-actions)). The generator must never fill these fields on its own authority. |
| **B2** | **No R06 build is deployed to the staging Worker.** Deploying one is reserved to Tidal Marlin #334 with separate owner authorization. | [#334](https://github.com/Bibleberry/Bibleberry/issues/334), [`docs/release/r06-staging-preflight.md`](../release/r06-staging-preflight.md) | **Decision D2:** use a local run of the same Worker against `staging` for early exploration, the #334 deployment for hosted exploration, or both. |
| **B3** | **No general-purpose, approved NDJSON import path exists.** `staging-fixtures.ts` imports only its own six built-in fixtures. The Sanity CLI importer is supported by Sanity but is not adopted in this repository, and `studio/sanity.cli.ts` defaults to `production`. | [`scripts/staging-fixtures.ts`](../../scripts/staging-fixtures.ts), [R05 runbook §10](../architecture/r05-stage3-infrastructure-runbook.md), [Drifting Comet runbook](drifting-comet-stage-a1-preflight.md) operator caveats | **Decision D3** and engineering scope **E1**, or an explicitly approved interim CLI lane ([§1.3](#13-import-and-validation-techniques-compared)). |
| **B4** | **Staging writes need Aaron's explicit scoped authorization**: operator, existing credential, exact IDs and permitted actions. | [#504](https://github.com/Bibleberry/Bibleberry/issues/504), [#333](https://github.com/Bibleberry/Bibleberry/issues/333) precedent | **Decision D4.** |
| **B5** | **January 2027 is reserved.** `month-2027-01`, `news-preview-2027-01` and the `drifting-comet-*` identities belong to Drifting Comet #333. There can be only one `monthlyPublication` per month (`_id` must equal `month-YYYY-MM`). | [`monthlyPublication.ts`](../../studio/schemaTypes/documents/monthlyPublication.ts), [January runbook §1 and §3](drifting-comet-stage-a1-preflight.md) | Golden Harvest never writes 2027-01. **Decision D7** settles what readers see on 1 January. |

**What happens if D1 is not decided:** nothing generated can appear in the reader, whatever the import technique. If Aaron chooses genuine review by Alexis (D1-a), the first slice is gated on her time: 31 Challenges and about 120 structured blocks for December alone.

### 1.3 Import and validation techniques compared

| Technique | Fit | Limits and prerequisites | Verdict |
| --- | --- | --- | --- |
| **Manual Studio authoring** (the Drifting Comet route) | Approved and familiar. Validation runs live in the form. | About 150 rich documents with thousands of Portable Text spans is impractical by hand and error-prone. It is the right tool for a few corrections. | Use **for spot corrections only**. |
| **Guarded manifest importer (E1)** generalizing `staging-fixtures.ts` | Reuses its accepted safety rules: pinned to `80016lrq`/`staging`; token only from the environment; dry run by default; raw-perspective preflight; create-only; raw readback; teardown disarmed. Adding an NDJSON manifest input, a namespace allowlist and asset upload fits the accepted architecture. | Needs a Dev scope and Review. Estimated Level 2–3, about 2–3 agent-days plus review. A scoped, revision-guarded replace mode is needed for corrections. | **Recommended durable path.** |
| **Sanity CLI `sanity dataset import <file> staging --missing`** | Sanity's native NDJSON import. Supports `_sanityAsset` file references. `--missing` skips existing IDs, so it is create-only and idempotent. | Not adopted in this repository. Does **not** run schema validation. `--replace` overwrites. The CLI defaults to production unless the dataset is typed correctly. Needs a write-capable session. Check exact flags against the pinned CLI version first. | **Acceptable interim lane for Tranche 1 only**, if Aaron approves it (D3), and only after the offline validator passes. |
| **BerryMark importer** | — | Out of scope by owner direction. It deliberately creates unapproved drafts. | Not used. |
| **Sanity Content Releases or `versions.**`** | — | The Drifting Comet preflight treats any release or version as a HOLD. Release gating is the gateway's job, not Sanity's. | Not used. |
| **Offline validation** (needed whatever the write path) | Existing, accepted building blocks: `validateDocument` from `@sanity/validation` (used by `studio/tests/*.test.ts`); `validateAndProjectChallenge`, `validateAndProjectMonthDetail`/`Preview`, `validateAndProjectLibraryMonthSummary`, `validateAndProjectNewsArticle` and `evaluateMonthProgress` (used offline by [`scripts/r08a-monthly-fixtures.ts`](../../scripts/r08a-monthly-fixtures.ts)); the reader zod mapper; `evaluateReadiness` through the read-only readiness client. | Not yet wrapped for an arbitrary corpus (E1). The Studio rules that call the Content Lake (linked Card checks) need a mock client built from the corpus, as the existing tests already do. | **Required before every write.** |

### 1.4 Smallest useful first increment

**Tranche 1 ("First Light"):** about 40 documents and 6 image assets for December 2026. It exercises Today, the active Month (introduction, Welcome, calendar, coming-soon days), all nine content blocks, explicit Finish and resume, Scripture capture, three ways to earn a Card, the Today announcement, the Field Notebook, Card viewing and sharing, and all three News categories.

A smaller slice is not practical. Validation requires a finalized month to reference a published Challenge in every one of its 28–31 slots before it can be approved or scheduled (`monthlyPublication.ts` §6b). An incomplete month therefore cannot be released.

Earliest realistic hands-on testing is **about 3–6 working days after D1–D4**. Generation runs in parallel with E1 ([§5.3](#53-earliest-useful-hands-on-testing)).

---

## 2. What is actually implemented

### 2.1 How content reaches the reader

```
Generated JSON (source of truth)
  → offline validator (Studio schema + gateway projection + readiness)
  → create-only import into private staging dataset
  → gateway Worker reads published content with the read-only token
  → R06 reader
```

- The gateway queries `https://80016lrq.api.sanity.io/v2026-11-01/data/query/staging` with `perspective=published`, never the CDN. Changes are visible on the next request, and responses are `Cache-Control: no-store` ([`query.ts`](../../src/gateway/query.ts)).
- Gateway routes ([`handler.ts`](../../src/gateway/handler.ts)): `/api/challenges`, `/api/challenges/:slug`, `/api/months/:ym/preview`, `/api/months/:ym`, the month progress route, `/api/library/months` (`limit` with default 12 and maximum 24, `cursor`, and `q`, which matches month name or title), and `/api/news` (`category`).
- Release is decided from the reader's local date, which the gateway computes from server UTC and `X-Bibleberry-Timezone` (default `America/New_York`) ([`localRelease.ts`](../../src/gateway/localRelease.ts)). A month slot is released when `slot.date <= authorizedLocalDate`. A month's advance preview opens on the 28th of the preceding month (27 February for March).

### 2.2 Challenge model: raw import shape compared with reader names

The reader's normalized names in `src/cms/sanity/types.ts` are **not** the names used in imported documents. Generators must use the Studio `_type` names in the first column.

| Raw Sanity `_type` (import) | Reader type | Needs `reviewStatus: "approved"` | Required for completion (reader) | Required fields and constraints (Studio, gateway and mapper together) |
| --- | --- | --- | --- | --- |
| `scriptureBlock` | `scripture` | No | Yes | `scripture`: `reference`, `translation`, `textStatus` (`provided`\|`referenceOnly`), `passage` only if provided, `usageRightsConfirmed` true whenever a passage is present, `practiceStatus` (`configured` needs provided text) |
| `richTextBlock` | `teachingText` | No | Yes | `body`: Portable Text with at least one block. Styles `normal`, `h2`, `h3`, `blockquote`; lists `bullet`, `number`; marks `strong`, `em`, `link` (http/https only) |
| `statementBlock` | `statement` | No | Yes | `text` required; `label` optional. **The Studio default label is "Alexis's teaching", so generators must always set an explicit label.** |
| `comparisonBlock` | `contrast` | **Yes** | Yes | `left` and `right`: `{title, body (Portable Text)}`; `footer` optional |
| `visualCardsBlock` | `visualCards` | **Yes** | Yes | `cards[]` (at least 1): `{_key, _type:"visualCard", title, body?}` |
| `connectedSequenceBlock` | `connectedSequence` | **Yes** | Yes | `steps[]` (at least 2): `{title, body}`; `cycle` boolean; `returnCaption` required when `cycle`; `conclusion` optional |
| `reflectionBlock` | `reflectionChoice` | **Yes** | **No** (optional) | `question` required; `choices[]` (2 or more if present): `{label, prompt}`; `closing` optional. Choices reveal a local prompt only; nothing is stored. |
| `optionalStudyBlock` | `optionalExploration` | **Yes** | **No** (collapsed) | `title`; `body` (Portable Text); `scriptures[]` keyed `scriptureReference`, which can be saved |
| `prayerBlock` | `prayer` | No | Yes | `paragraphs[]` (at least 1 non-empty string) |

Other dimensions that are already supported:

- **Screens** (`challengeScreen`): stable `_key` (the resume identity), optional `screenLabel` (shown as the step label) and `heading`, at least one block, no fixed count.
- **Primary Scripture**: required and rendered as the primary panel.
- **Optional `summary`**.
- **`companionLinks[]`**: `provider` is one of `social`, `patreon`, `podcast`, `walkingReel`, `youtube`, `other`; `url` is optional. Links are never part of completion, and Studio says "never invent a media or social URL".
- **`series`/`sequence`**: projected by the gateway. Whether R06 displays them is **unverified**.
- **`keywords`**: not projected to readers.
- **`withdrawn`**.

Gateway-only constraints:

- `screens[]._key` must be unique and non-empty.
- Every block must sanitize. An unknown `_type` or invalid Scripture fails the whole Challenge closed.
- A Challenge `_id` must contain no `.`. The Library rejects dotted IDs ([D-4](drifting-comet-stage-a1-preflight.md#6-readiness-vs-gateway-parity-findings-for-separate-engineering-assignment)).

**Categories.** `challengeType` is one of `teaching`, `discipline`, `reflection`, `memorization`. In R06 it labels and routes Today and Month entries. **It does not select a different interaction engine.** All four categories use the same shared player.

**Memorization.** `practiceStatus: "configured"` is validated, but the ordinary reader shows nothing for it. The practice note appears only in diagnostics ([`challengePlayerModel.ts` lines 81–112](../../src/components/challenge/challengePlayerModel.ts)). **No memorization practice engine exists in R06.** A "memorization" day can therefore only be Scripture-centred presentation, not practice.

**The seven experience formats.** [CMS §4.3](../architecture/content-management-and-publishing.md#43-challenge-authoring-and-format-extensibility) and the [R04/R10 matrix](r04-r10-finish-resume-matrix.md#envisioned-formats-that-still-need-decisions) still have the taxonomy and each format's built-in completion rules undecided. Golden Harvest does not name or simulate them. The weekly rhythm in [§3.3](#33-composition-library) borrows only the **approved direction** (Wednesday discipline, Sunday Biblical-Discovery-style study, [biblical-discovery §3](../product/biblical-discovery-and-scripture.md#3-weekly-experience-biblical-discovery-replaces-the-memorization-slot)), expressed with existing blocks.

### 2.3 Surfaces: status, content needed and tranche

Status words:

- **Implemented** means present in the R06 source and covered by the accepted automated M1 evidence with synthetic fixtures ([#328](https://github.com/Bibleberry/Bibleberry/issues/328), Review PASS at `0cfa1e5d`). It does **not** mean accepted against live staging content.
- **Present** means found in source but not separately confirmed here.

| Surface (R06 route) | Status | Content it needs | Tranche |
| --- | --- | --- | --- |
| First-use Introduction, Guided App Tutorial, About, Introduction replay, Appearance, Account & Progress | Implemented or present, **app-owned copy** | None from Sanity. Golden Harvest must not add any. | — |
| **Today** primary action (`#/`) | Implemented ([`TodayHost`](../../src/readerShell/today/TodayHost.tsx)) | A scheduled current month with today's slot released | T1 |
| Today earned-Card announcement and View Discoveries | Implemented (#322) | Discoveries whose qualifying Challenges are already released | T1 |
| Today guest invite after three Finishes | Present ([`TodayGuestInvite`](../../src/readerShell/today/TodayGuestInvite.tsx)) | Any three released Challenges | T1 |
| Today prior-month continuation (at most one historical suggestion) and the one-time post-rollover continuation | Present ([`priorMonthContinue.ts`](../../src/readerShell/today/priorMonthContinue.ts), [`todayShelfRollover.ts`](../../src/readerShell/today/todayShelfRollover.ts)) | A historical month partly completed; a natural month boundary (1 January) | T2, plus the natural date |
| **Month**, active (`#/month/:ym`): introduction, Welcome, calendar, coming-soon days, progress, earned Cards, cover image | Implemented ([`MonthScreenView`](../../src/components/month/MonthScreenView.tsx)) | Complete finalized month with introduction and Welcome; optional `coverImage` | T1 |
| Month, advance preview phase and preview News banner | Implemented | A future month inside its preview window, plus `news-preview-YYYY-MM` | T3b (February 2027) only if D7 allows. The window from 28 to 31 December belongs to #333's January month. |
| Month, historical phase | Implemented | Past months | T2 |
| **Challenge player** (`#/challenge/:slug`): screens, step labels, Exit with preserved progress, reload and resume, explicit Finish, reread without double credit | Implemented ([`ChallengePlayer`](../../src/components/challenge/ChallengePlayer.tsx)) | Many screen counts and densities | T1 |
| All nine content blocks (renderer [`CmsContentBlocks.tsx`](../../src/components/challenge/CmsContentBlocks.tsx)) | Implemented | Every block, with optional sub-fields present and absent | T1 |
| **Scripture capture** (Save Scripture on primary, block and optional-study Scripture panels) | Implemented (#404, F4), saves the citation only (`reference`+`translation`) ([`validation.ts`](../../src/scriptureCapture/validation.ts)) | Provided and reference-only passages; deliberate duplicate references | T1 |
| **Saved Scripture** collection (`#/saved-scripture`): details and removal | Implemented (#498 gates removal) | Saved entries from several Challenges | T1 |
| **Field Notebook** (`#/notebook`): earned Cards, New Discoveries, lifetime count, search by book, theme and keyword | Implemented; monthly awards only | Cards with `scriptureCitation.book`, `theologicalThemes`, `keywords` | T1, T2 |
| Earned Card viewer and Share (`shareEligible`, export attribution) | Implemented (#413, F3) | Cards with `shareEligible` both true and false | T1 |
| **Library** historical catalogue and month search | Implemented (gateway `q`; [`libraryMonthSearch.ts`](../../src/lib/libraryMonthSearch.ts)) | Two or more historical months with distinct titles | T2 |
| **Shelf**: capacity 3, Keep, Active Focus, rollover admission or eviction | Implemented ([`MAX_SHELF_CAPACITY = 3`](../../src/shelf/types.ts), [`policy.ts`](../../src/shelf/policy.ts)) | Three historical months fill it; a fourth arrives naturally on 1 January | T2, T3 |
| **News** (`#/news`): featured article, category filter, article Portable Text, cover image with alt-text fallback | Implemented ([`NewsReaderView`](../../src/components/news/NewsReaderView.tsx), [`NewsArticleCard`](../../src/components/news/NewsArticleCard.tsx)) | `monthlyPreview`, `ministryUpdate`, `announcement`; covers present and absent; short and long bodies; future publish dates | T1–T3 |
| Foundations (`Library → Foundations`) | Overview with empty or unavailable state **only** ([`FoundationsOverview.tsx`](../../src/readerShell/foundations/FoundationsOverview.tsx)) | **None possible.** No gateway route exists. | Unsupported |
| More → Resources | "No resources are available here yet". `ministryResource` and `resourceSection` exist only in the schema; no gateway route | **None possible** | Unsupported |
| Foundation, tutorial and Special Experience Cards; non-monthly awards | Not implemented (G07 deferred, [audit §6.6](../project/r06-production-implementation-audit.md)) | None | Unsupported |
| Memorization practice; seven formats and their built-in Finish rules; worksheets, PDFs and embedded media | Not implemented or undecided | None. Companion links may carry metadata only. | Unsupported |
| `/api/challenges` standalone `releaseAt` catalogue | Gateway implemented; not a primary R06 surface | Not targeted. The #63 fixture already exercises it. | — |

---

## 3. Recommended corpus

### 3.1 Months, dates and why this shape

| Month | Role on 2026-12-01 | Theme (working, test-only) | Challenges | Discoveries + full-month Card | Notable month-level features | Tranche |
| --- | --- | --- | --- | --- | --- | --- |
| **2026-12** | Current (active) | *Light for the Long Night* (Advent and Christmas) | 31, rich | 3 + full = **4 Cards** | Cover image; two preview screens; Welcome with a Scripture block | **T1** |
| **2026-11** | Historical | *Abide* (John 15) | 30, medium | 2 + full = 3 Cards | **No** cover image; one preview screen; a discovery covering a whole week | T2 |
| **2026-10** | Historical | *Songs for the Road* (Psalms of Ascent) | 31, Scripture-heavy | 2 + full = 3 Cards | Cover image; one `challengeSeries` with 15 sequenced Challenges | T2 |
| **2026-09** | Historical | *Wisdom for Ordinary Days* (Proverbs and James) | 30, mostly short | 1 + full = 2 Cards | **Roster v2 amendment**: one slot formally withdrawn, with `priorRosters` and `withdrawalReason` | T3 |
| 2027-02 *(optional)* | Future → preview from 28 January | *On the Mountain* (Matthew 5–7) | 28 | 2 + full | 28-day month; natural advance preview | T3b, only if D7 allows |
| ~~2027-01~~ | — | **Reserved for Drifting Comet #333** | — | — | — | Never written by Golden Harvest |

Why this shape:

- **One current plus three historical months** rather than #504's one plus two. Three historical months exactly fill the Shelf (capacity 3). December becomes a fourth historical month naturally on 1 January, which exercises rollover admission or eviction ([`policy.ts`](../../src/shelf/policy.ts)) without any extra content. Two historical months would never test a full Shelf until February.
- **Library pagination (more than 12 months) is not targeted.** It would cost about 270 more Challenges for little value, and the gateway tests cover it offline.
- **Real calendar only.** Past months are fully released. December releases one day at a time. No month is scheduled in the far future, and no clock is changed.
- **Volume:** about 122 Challenges, 4 months, 12 Cards, about 10 News articles and 1 series. That is roughly 150 documents and 16 image assets. Optional February adds about 33 documents.

### 3.2 Distribution across the corpus

| | December (T1) | November | October | September |
| --- | --- | --- | --- | --- |
| Category: teaching / discipline / reflection / memorization | 17 / 5 / 5 / 4 | 15 / 5 / 6 / 4 | 16 / 5 / 6 / 4 | 15 / 4 / 9 / 2 |
| Screens per Challenge (range) | 1–10 | 2–6 | 1–5 | 1–3 |
| Approximate words per Challenge | 120–2,800 | 400–1,500 | 250–1,200 | 100–700 |
| Patterns used ([§3.3](#33-composition-library)) | All 16 | 12 or more, recombined | 10 or more, Scripture-heavy | Mostly P2, P6, P8 and P10 ("light month") |
| Companion links | 4 days | 2 days | 1 day | 0 |

Each month should feel different as a whole, not only day to day. Every day carries a coherent theme so that it reads like a real publication. "Rich" never means padded.

### 3.3 Composition library

These patterns are combinations of the **nine supported blocks**. They are not Challenge formats. Codes used below:

- **SCp** Scripture with provided WEBP text; **SCr** reference-only Scripture
- **TT** teaching text; **ST** statement
- **CO** contrast
- **VC*n*** visual cards (*n* cards)
- **SQ*n*L / SQ*n*C** connected sequence, linear or cycle (*n* steps)
- **RF*n*** reflection (*n* choices)
- **OX*n*** optional study (*n* nested Scriptures)
- **PR*n*** prayer (*n* paragraphs)
- `|` separates screens

| Code | Pattern | Shape | Main reader risk it exposes |
| --- | --- | --- | --- |
| P1 | Expository long-form | 6–7 screens; TT with h2/h3, lists, blockquote, links; OX; PR | Long reading, scroll, 200% text, resume in the middle |
| P2 | Compact visual | 1–2 screens; VC or CO plus ST | Short days after long ones; card grid at 320 px |
| P3 | Contrast-led | 3 screens; reference-only primary; CO with long sides; RF | Contrast stacking on narrow screens |
| P4 | Linear sequence | 3–4 screens; SQ with 4–6 steps | Sequence arrows on mobile; conclusion present or absent |
| P5 | Cyclical sequence | SQ cycle with `returnCaption` | Cycle rendering |
| P6 | Reflection-centred | Two RF blocks (with and without closing); PR | Optional interaction never blocks Finish |
| P7 | Discipline and practice | Numbered-list TT; VC or SQ as steps; RF; PR | Practice copy without timers or gating |
| P8 | Prayer-centred | Long SCp passage; PR with 5–6 paragraphs | Long passage plus long prayer |
| P9 | Scripture-memory-centred | SCp with `practiceStatus: configured`; ST; VC chunks; RF | Configured practice stays invisible and harmless (no engine) |
| P10 | Minimal | 1 screen, 2 blocks; label and heading omitted | Finish on a single screen; empty optional labels |
| P11 | Marathon | 10 screens of 1–2 blocks | Step indicator, Exit, resume at screen 7 |
| P12 | Everything day | All nine blocks; 3 companion links (one URL) | Full renderer coverage; optional study with saveable Scripture |
| P13 | Scripture-dense discovery (Sunday) | 2–4 Scripture panels; CO; SQ; OX | Several Save controls on one screen; comparing passages |
| P14 | Dense screen | 2 screens × 6–7 blocks | Scroll within a long screen; restoring the scroll position |
| P15 | Plain long narrative | Long paragraphs without headings; very long passage | Readability; long-passage overflow |
| P16 | Reference-only | Every Scripture reference-only; OX with reference-only items | Reference-only panel; saving citations without text |

### 3.4 December 2026 day-by-day composition matrix (Tranche 1)

Notes for reading the matrix:

- Day of week: 1 December 2026 is a Tuesday.
- Titles are working test titles.
- All passage text is **WEBP**, sourced verbatim as described in [§6.4](#64-scripture-rules). The primary Scripture is always shown, so it is not repeated in the composition column.
- Discoveries: **D1** *First Light* = days 1–3. **D2** *Sunday Echoes* = days 6, 13, 20, 27. **D3** *Words to Keep* = days 5, 12, 19, 26. **Full** *Complete December* = all 31.

| Day | Title | Category | Pattern | Ordered screens and blocks | Size | Primary Scripture and assets | Optional parts and edge cases | What it exercises |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Tue | The People Who Walked in Darkness | teaching | P12 | SCp TT \| TT(h2, bullets) ST \| CO VC4 \| SQ5L \| RF4 OX2 \| PR3 | 6 scr, ~1,600 w | Isa 9:2–7 (p) | 3 companion links (1 with URL); D1 | All nine blocks on the first day; open and skip optional study; save nested Scripture |
| 2 Wed | Keeping Watch: A Morning Practice | discipline | P7 | SCp TT(numbered) \| VC5 \| RF3+closing \| PR2 | 4 scr, ~900 | Ps 130:5–6 | D1 | Discipline rhythm; numbered list |
| 3 Thu | Four Names for One Child | teaching | P2 | SCp VC4 \| CO ST | 2 scr, ~450 | Isa 9:6 | D1 completes, so the **first Card can be earned on the import day** | Today announcement; Field Notebook "New" |
| 4 Fri | From Promise to Fulfillment | teaching | P4 | SCr TT \| SQ6L+conclusion \| ST | 3 scr, ~700 | Gal 4:4–5 (r) | — | 6-step sequence on mobile |
| 5 Sat | Words to Keep: A Light Has Shone | memorization | P9 | SCp(practice configured) \| VC3 ST \| RF2 | 3 scr, ~350 | Isa 9:2 | D3 | Configured practice invisible; Isa 9:2 and Isa 9:2–7 save as separate entries |
| 6 Sun | Echoes of Light: Genesis 1 and John 1 | teaching | P13 | SCp SCp \| CO \| SQ4L \| OX1(r) RF3 | 4 scr, ~1,000 | Gen 1:1–5; John 1:1–5 | D2 | Two Save controls on one screen |
| 7 Mon | A Lamp in a Dark Place | reflection | P10 | SCp ST (no label, no heading) | **1 scr**, ~120 | 2 Pet 1:19 | No summary | Single-screen Finish; empty step label |
| 8 Tue | The Long Silence Between the Testaments | teaching | P11 | TT \| TT ST \| SCr \| TT \| VC3 \| TT \| SQ4C \| TT \| ST \| PR1 | **10 scr**, ~2,200 | Mal 4:2 (r) | — | Exit at screen 6, reload, resume; long step indicator |
| 9 Wed | Praying the Song of Zechariah | discipline | P8 | SCp(12 verses) TT \| PR6 | 2 scr, ~800 | Luke 1:68–79 | — | Long passage and long prayer at 200% text |
| 10 Thu | Fear Not: Zechariah and Mary | teaching | P3 | SCr SCr \| CO(long sides, footer) TT \| RF4+closing | 3 scr, ~900 | Luke 1:13 (r) | — | Reference-only primary; contrast stacking at 320 px |
| 11 Fri | What the Prophets Saw | teaching | P14 | SCp TT ST VC3 TT SCr ST \| CO TT SQ3L TT RF2 OX2 PR1 | 2 scr × 7 blocks, ~1,500 | Isa 40:1–5 | — | Dense screens; restoring scroll on resume (verify) |
| 12 Sat | Words to Keep: Nothing Is Impossible | memorization | P9 | SCp(practice) ST \| VC4 RF3 | 2 scr, ~250 | Luke 1:37 | D3 | Short memory day |
| 13 Sun | Waiting, Watching, Welcoming, Worship | teaching | P5 | SCp TT \| SQ4C+returnCaption+conclusion \| RF3 | 3 scr, ~750 | Hab 2:3 | D2 | Cycle sequence |
| 14 Mon | What Are You Waiting For? | reflection | P6 | SCp TT \| RF5+closing \| RF2 PR2 | 3 scr, ~600 | Ps 27:13–14 | Second RF has no closing | Two reflections; choices are not stored |
| 15 Tue | The Magnificat: A Song That Turns the World Upside Down | teaching | P1 | SCp TT \| TT(h2/h3, blockquote) \| TT(nested bullets) ST \| TT(link) \| OX3(p, p, r) \| PR3 | 6 scr, **~2,800** | Luke 1:46–55 | 1 companion link without URL (availability note); long title | Longest teaching text; Portable Text variety |
| 16 Wed | Making Room: A Practice of Simplicity | discipline | P7 | SCp TT(numbered) \| VC6 (two cards without body) \| RF3 PR1 | 3 scr, ~700 | Luke 2:7 | — | Visual cards with missing body |
| 17 Thu | Small Among the Clans: Bethlehem | teaching | P16 | SCr TT \| SCr SCr ST \| OX2(r, r) | 3 scr, ~800 | Mic 5:2 (r) | — | Every Scripture reference-only; saving citations |
| 18 Fri | Shepherds and Magi | teaching | P2 | SCr CO ST | **1 scr**, ~400 | Luke 2:8 (r) | — | Structured block on a one-screen day |
| 19 Sat | Words to Keep: The Dawn From on High | memorization | P9 | SCp(practice) \| ST VC3 \| SCp(same reference) RF2 | 3 scr, ~300 | Luke 1:78–79 | D3 | Same reference twice in one Challenge share save state |
| 20 Sun | From Tabernacle to Manger | teaching | P13 | SCp SCp \| TT(Hebrew שָׁכַן, Greek ἐσκήνωσεν) \| CO SQ3L \| OX2 RF3 | 4 scr, ~1,100 | Exod 40:34–35; John 1:14 | D2 | **Non-Latin glyphs** under intended and fallback fonts (see F5 history) |
| 21 Mon | The Longest Night | reflection | P10 | SCp RF3 | **1 scr**, ~180 | Ps 139:11–12 | Candidate edge: a reflection with no choices (question and closing only). The schema allows it; include it only if the validator and renderer pass. | Minimal reflection day |
| 22 Tue | Joseph's Four Dreams | teaching | P4 | SCr TT \| SQ4L (no conclusion) \| TT ST \| OX1(p) | 4 scr, ~900 | Matt 1:20–21 (r) | — | Sequence without conclusion |
| 23 Wed | A Prayer for the Weary Before Christmas | discipline | P8 | SCp \| TT \| PR5 | 3 scr, ~650 | Matt 11:28–30 | — | Prayer-led discipline |
| 24 Thu | The Night the Sky Spoke | teaching | P15 | SCp(20 verses) \| TT(long plain) \| TT SCp(Luke 2:10–11) \| ST PR1 | 4 scr, ~2,000 | Luke 2:1–20 | Luke 2:10–11 repeats day 26's primary | **Longest passage**; duplicate saves across days |
| 25 Fri | The Word Became Flesh | teaching | P1 | SCp TT \| TT(h2, Greek λόγος) \| CO \| VC4 \| SQ5C \| OX3 RF3 \| PR3 | **7 scr**, ~2,500 | John 1:1–18 | 2 companion links without URL | Christmas showcase |
| 26 Sat | Words to Keep: Good News of Great Joy | memorization | P9 | SCp(practice) ST \| RF2 | 2 scr, ~200 | Luke 2:10–11 | D3 completes | Earn after a gap in the week |
| 27 Sun | Simeon and Anna: Two Witnesses | teaching | P13 | SCp SCr \| CO \| VC2 TT \| RF3 | 4 scr, ~1,000 | Luke 2:29–32 | D2 completes | Sunday-only discovery earned at the end of the month |
| 28 Mon | Looking Back on the Year's Light | reflection | P6 | TT RF3+closing \| PR2 | 2 scr, ~400 | Ps 36:9 | No Scripture block beyond the primary | Primary-only Scripture |
| 29 Tue | Seedtime and Harvest | teaching | P5 | SCp TT \| SQ5C \| ST OX1 | 3 scr, ~800 | Gen 8:22 | — | Second cycle, different length |
| 30 Wed | An Examen for the Year's End | discipline | P7 | SCp TT \| SQ5L (practice steps) \| RF4 \| PR2 | 4 scr, ~900 | Ps 90:12 | — | Sequence used as practice steps |
| 31 Thu | Watchnight: Keeping Vigil at the Turning of the Year With Psalm 121 | reflection | P14 (lighter) | SCp(8 verses) TT \| VC3 ST RF3 \| PR3 | 3 scr, ~900 | Ps 121 | Long title; 1 podcast companion link (metadata only) | Full-month Card possible; **rollover to January the next day** |

**Coverage proof for December:**

| Block or dimension | Days present |
| --- | --- |
| SCp (block) | 1, 2, 3, 5, 6, 9, 11, 12, 13, 14, 15, 16, 19, 20, 23, 24, 25, 26, 27, 29, 30, 31 |
| SCr (block or primary) | 4, 6, 8, 10, 11, 15, 17, 18, 22, 27 |
| TT | 1, 2, 4, 8, 9, 10, 11, 13, 14, 15, 16, 17, 20, 22, 23, 24, 25, 27, 28, 29, 30, 31 |
| ST | 1, 3, 4, 5, 7, 8, 11, 12, 15, 17, 18, 19, 22, 24, 26, 29, 31 |
| CO | 1, 3, 6, 10, 11, 18, 20, 25, 27 |
| VC | 1, 2, 3, 5, 8, 11, 12, 16, 19, 25, 27, 31 |
| SQ linear / cycle | 1, 4, 6, 11, 20, 22, 30 / 8, 13, 25, 29 |
| RF | 1, 2, 5, 6, 10, 11, 12, 13, 14, 16, 19, 20, 21, 25, 26, 27, 28, 30, 31 |
| OX | 1, 6, 11, 15, 17, 22, 25, 29 |
| PR | 1, 2, 8, 9, 11, 14, 15, 16, 23, 24, 25, 28, 30, 31 |
| Companion links | 1 (3, one URL), 15, 25 (2), 31 |

- **Screens per Challenge:** 1 screen on 3 days; 2 on 6; 3 on 11; 4 on 7; 6 on 2; 7 on 1; 10 on 1.
- **Consecutive days never share a pattern.** All nine blocks appear by day 4, and the cycle sequence by day 8.
- **Combinations that need verification** before or during Tranche 1:
  - restoring the scroll position inside a dense screen (days 11 and 31);
  - a reflection with no choices (day 21);
  - Greek and Hebrew glyphs under the strict font profiles (day 20);
  - whether `series` is displayed (October);
  - month cover image cropping;
  - empty `screenLabel` and `heading` (day 7).

### 3.5 Historical months (Tranches 2 and 3)

These are matrices of the same kind. Each historical month is generated from the composition library with a **different rotation and density**, and is checked against the same rules: no consecutive repeated pattern, every block at least four times per month, at least one 1-screen and one 6-screen-or-longer day.

Month-specific requirements:

- **November, *Abide*.** Discovery *Remain* covers 1–7 November, a whole week that can be caught up historically. Discovery *Fruit That Lasts* uses five scattered days. One day is identical in structure to a December day but differs in length (a rendering comparison). No cover image.
- **October, *Songs for the Road*.** One `challengeSeries` (`gh-series-psalms-of-ascent`) links 15 Challenges with `sequence` 1–15 on non-consecutive dates, which tests that the gateway does not infer adjacency. Full psalm texts are provided (Psalms 120–134). One Challenge covers a whole psalm in a single long Scripture panel.
- **September, *Wisdom for Ordinary Days*.** A light month: mostly P2, P6, P8 and P10. **Roster v2 amendment:** day 14's slot is `withdrawn` with a `withdrawalReason`; `priorRosters[0]` keeps the v1 roster; the discovery and the full-month target exclude day 14 (V-DISC-SUBSET). This covers the formally supported withdrawal state without touching #333's withdrawal rehearsal.

### 3.6 Scripture Cards and artwork

- **Twelve Cards:** 4 for December, 3 for November, 3 for October and 2 for September. Each thematic Card is `cardCategory: monthlyThematic` and each full-month Card is `monthlyFull`. Each has `plannedYearMonth` set to its month and `assetRevision: "v1"`.
- **Real WEBP verses on the Card art**, with `scriptureCitation.translation: "WEBP"` and `usageRightsConfirmed: true` under D5. `accessibleTranscription` must exactly equal the visible text. `illustrationAlt` describes only the illustration. `book`, `theologicalThemes` and `keywords` are filled so the Field Notebook search has something to find.
- **Meaningful qualification.** Each discovery's qualifying set follows the month's thematic arc and creates a distinct earning journey:
  - immediate (D1);
  - one day a week across the month (D2, D3);
  - catch up a whole historical week (November);
  - scattered days (November);
  - excluding a withdrawn day (September).
  Qualifying sets are never arbitrary.
- **Share eligibility is mixed** across the Cards (for example D1 and D3 true, D2 false), so the viewer shows the Share control both present and absent.
- **Artwork:** original **programmatic** artwork, following the Drifting Comet precedent. Render SVG primitives to RGB PNG at 1200 × 1600 (3:4) with an open-licensed typeface. Each Card carries a small, legible **"Test corpus"** mark. Each file has a recorded SHA-256 checksum. `rightsAndAttribution.attribution` reads "Bibleberry test corpus · original programmatic artwork (Golden Harvest)". `usageRightsConfirmed` stays false until Aaron accepts the exact checksums (D5). AI-generated illustration is **not** the default; it needs its own rights decision.
- **Month and News covers:** two month covers (December and October) and two News covers, around 1600 × 900, programmatic, each with alt text.
- **Visibility of assets.** Sanity serves image assets from its CDN by URL. Assume an uploaded image is viewable by anyone who has the URL, even though the dataset is private (verify against Sanity's current documentation). Upload only original test art.

### 3.7 News

| Tranche | Article (`_id`) | Category | `publishOnDate` | Shape |
| --- | --- | --- | --- | --- |
| T1 | `news-preview-2026-12` | monthlyPreview | 2026-11-28 | Cover, 3-paragraph body, `relatedMonth` and reciprocal `month.previewNews` |
| T1 | `gh-news-2026-12-welcome-testers` | announcement | 2026-12-01 | No cover, short body |
| T1 | `gh-news-2026-12-advent-update` | ministryUpdate | 2026-12-10 | Long body (h2, list, link); **future-dated at import**, so it appears naturally |
| T1 | `gh-news-2026-12-christmas-schedule` | announcement | 2026-12-22 | `relatedMonth` → December; cover |
| T2 | `news-preview-2026-11`, `news-preview-2026-10` | monthlyPreview | 2026-10-28, 2026-09-28 | Older items in the index |
| T2 | Two `gh-news-2026-1x-*` | ministryUpdate / announcement | October and November dates | Variety of body lengths |
| T3 | `news-preview-2026-09` | monthlyPreview | 2026-08-28 | — |
| T3 | `gh-news-2026-12-withdrawn-check` | announcement | 2026-12-02 | `withdrawn: true`. Must never appear (negative case) |
| T3b | `news-preview-2027-02` | monthlyPreview | 2027-01-28 | Only if D7 allows |

Every article includes a `body`. `portableTextField` makes `body` required in Studio ([`fields.ts`](../../studio/schemaTypes/fields.ts), [`newsArticle.ts` line 77](../../studio/schemaTypes/documents/newsArticle.ts)).

### 3.8 Labeling, provenance and where the source lives

- **Nothing is attributed to Alexis.**
  - Every `statementBlock.label` uses an approved neutral label: "Key idea", "Remember", "Consider", "Test teaching".
  - Every `sourceTitle` reads "Golden Harvest synthetic test corpus · …".
  - Every `reviewNotes` begins "SIMULATED SYNTHETIC ELIGIBILITY" under D1-b.
  - Each month subtitle and Welcome screen says plainly that the content is representative test material, not Bibleberry teaching.
  - Reuse the [Drifting Comet attribution audit query](drifting-comet-stage-a1-preflight.md#5-final-stage-a1-manual-studio-execution-procedure), scoped to Golden Harvest IDs.
- **Realism inside the Challenges.** Titles and teaching read like a real publication. The test marking lives at month, Welcome, Card and metadata level, so it does not degrade the hands-on experience.
- **Editable source of truth.** Keep one JSON file per document in Sanity document shape, plus a tranche `manifest.json` and the asset files. Generated NDJSON is a build output, never edited by hand.
  - **Recommended location (D6):** `docs/testing/golden-harvest/` in this repository. `docs/**` is outside the reader bundle and is classified "known unrelated" for CI ([`check-scope.mjs`](../../scripts/ci/check-scope.mjs)), so it is cheap to review. It is versioned and reviewable through the normal PR process.
  - **The repository is public.** The labeled synthetic text and original art are safe to publish there, but Aaron should consciously accept that "theological placeholder" copy will be publicly visible.
  - **Alternative:** a private repository or another private store chosen by Aaron. Creating a repository is a reserved settings decision.

---

## 4. Identifiers, references and assets

| Document | `_id` | Slug | Notes |
| --- | --- | --- | --- |
| Challenge | `gh1-YYYY-MM-DD` (for example `gh1-2026-12-01`) | `gh-YYYY-MM-DD-<kebab-theme>`, fixed at generation | No `.`; never `drafts.` or `versions.`; reader identity becomes `cms:gh1-2026-12-01`. `gh1` is corpus generation 1 ([§5.5](#55-reset-cleanup-and-relaunch)). |
| Month | `month-YYYY-MM` (required by validation) | — | One per month per dataset |
| Preview News | `news-preview-YYYY-MM` (required by validation) | `gh-YYYY-MM-preview` | `category: monthlyPreview`; `publishOnDate` no earlier than the preview start |
| Other News | `gh-news-YYYY-MM-<slug>` | same as `<slug>` with a `gh-` prefix | — |
| Scripture Card | `card-gh-YYYY-MM-<discovery>` / `card-gh-YYYY-MM-full` | the ID without `card-` | Pattern `card-<slug>` |
| Series | `gh-series-<slug>` | `gh-series-<slug>` | October only |
| Image asset | content-addressed `image-<sha1>-<W>x<H>-png`, created by Sanity on upload | original filename `gh-YYYY-MM-<name>-v1.png` | Re-uploading the same bytes gives the same asset, so uploads are idempotent |

Reference rules:

- `slots[].challenge`, `discoveries[].qualifyingChallenges[]`, `discoveries[].card`, `fullMonthCard.card`, `previewNews` and `relatedMonth` are **weak**. In NDJSON they are written `{"_type":"reference","_ref":"…","_weak":true}`.
- Slot `_key` values are `day-01` to `day-31`.
- `rosterFinalization.finalizedChallengeIds` lists the exact base Challenge IDs.
- In source files, image fields use Sanity's native NDJSON asset convention, `"_sanityAsset": "image@file://./assets/<file>"`. The Sanity CLI understands it directly, and E1 can parse it. The offline validator replaces it with a synthetic, correctly bound CDN URL (`https://cdn.sanity.io/images/80016lrq/staging/…`) so that Card artwork checks run offline.

**Reserved identities that must never be written** (collision preflight scope):

- the six #63 fixtures under `r05-3b-*`;
- the R08A offline identities for 2096-02 and 2098-02/03/04, and their Challenge, Card and News IDs;
- Drifting Comet: `month-2027-01`, `news-preview-2027-01`, `card-drifting-comet-2027-01-*`, `drifting-comet-2027-01-*` slugs and the PNG filenames in its runbook.

---

## 5. Phased sequence

### 5.1 Phases

| Phase | Outputs | Depends on | Accountable | Acceptance checks | Effort / risk |
| --- | --- | --- | --- | --- | --- |
| **T0 · Decide and tool up** | Decisions D1–D6 and D8–D9 recorded on #504. Dev scope E1 dispatched. Content agent selected. | This plan reviewed | Aaron (decisions); Dev (E1 scope); Admin (coordination) | Each decision recorded with its exact scope | Aaron about 1–2 hours. E1 about 2–3 agent-days plus Review. Risk: medium (mocking Studio's remote checks) |
| **T1 · First Light (December)** | 31 Challenges, the month, 4 Cards, 4 News, 6 assets, manifest, checksums, composition-matrix conformance report | D1, D3, D5, D6, D8; E1 validator (or an approved interim) | Content agent (generation and validation); Aaron (manifest and art approval, D4 authorization, import or delegated operator) | Offline validator V1–V6 at zero errors; live collision preflight V7 CLEAR; readback V8; readiness `checksPass`; gateway smoke shows `/api/months/2026-12` active with today's slot available | Generation 1–2 agent-days; art half a day; Aaron's review 1–2 hours; import plus checks about 1 hour. Risk: medium (first use of the toolchain) |
| **Hands-on session 1** | Exploratory observations against T1 | T1; reader route D2 | Aaron with Admin guidance; defects go to Dev | Observations recorded on #504 or deduplicated candidate Issues, separating defects from data and environment problems | Ongoing |
| **T2 · History (November, October)** | 61 Challenges, 2 months, 6 Cards, 1 series, 4 News, assets | T1 learnings; same gates | Same as T1 | Same checks plus Library index (2 months), month search by name and title, historical credit and Card earning, prior-month continuation | 2–3 agent-days. Risk: low. Historical months have **no date dependency** and can be imported any time after T1 |
| **T3 · Breadth and edges (September plus negatives)** | 30 Challenges with the roster v2 amendment, 2 Cards, preview News, withdrawn-News negative | T2 | Same | Shelf full (3 of 3); withdrawn slot shown correctly; withdrawn article absent | 1.5–2 agent-days. Risk: low to medium (amendment rules) |
| **Natural events** | 1 January rollover: December becomes historical; Shelf admission or eviction; one-time post-rollover continuation | T1 complete before 31 December; D7 | Aaron observes | Observed on the real date; anything not observed is recorded as not observed | No cost; date-bound |
| **T3b · February 2027 (optional)** | 28 Challenges, month, 3 Cards, preview News for 2027-01-28 | D7; coordinated with #333 | Same | Advance preview from 28 January; active from 1 February | 1.5–2 agent-days |
| **T4 · Maintenance** | Re-validate the corpus whenever schema or gateway changes; versioned regeneration | E1 | Content agent (Publisher later, if established); Dev for tooling | Validator rerun at the new `main` SHA, with the result recorded | Small, recurring |

### 5.2 Alternative orders considered

| Alternative | Why not first |
| --- | --- |
| History first | Historical months need no date, but Today would have no current month, which is the weakest first impression. Keep history as the fast follow-up (T2). |
| Thin breadth first (four sparse months) | Reproduces the "30 near-identical devotionals" problem Aaron wants to avoid, and only proves plumbing. |
| A standalone `releaseAt` showcase Challenge (#63-style) | Not reachable from Today or Month. Low value for R06. |
| Wait for the #333 January rehearsal | Delays all testing to January and uses minimal one-statement content. |
| Enrich January by **revising #333** | Viable only if Aaron and Dev change #333's manual, Alexis-reviewed scope. That is decision D7, not a Golden Harvest assumption. |

### 5.3 Earliest useful hands-on testing

The critical path is D1 → E1 validator (or an approved interim) → T1 validation → D4 import → reader route (D2). Generation and artwork run alongside E1.

- **Durable lane:** about **4–6 working days** after D1–D4, so around 7–10 December 2026 if decisions are recorded on 2–3 December.
- **Interim lane** (D3-b, about 3–4 working days): the content agent runs the existing projection and schema modules locally as an unrecorded check, and Aaron imports Tranche 1 with `sanity dataset import --missing` against `staging`. This is faster but less reproducible. E1 still lands before T2.
- **If Tranche 1 slips past about 20 December,** December still runs out on the 31st. Import anyway: rollover and historical testing remain valuable, and T2 can follow immediately.

### 5.4 Practical workflow for Aaron and the content agent

1. Aaron records D1–D9 on #504. Dev dispatches E1.
2. The agent generates Tranche 1 source JSON from [§6](#6-content-generation-specification) and the [§3.4](#34-december-2026-day-by-day-composition-matrix-tranche-1) matrix. It sources WEBP text verbatim, renders the art, and runs the validator. Corrections loop until V1–V6 pass.
3. The agent opens a content PR (corpus files only, `Refs #504`) with the manifest, checksums, validator output and a rendered preview list. Review dispositions it.
4. Aaron approves the manifest and the art checksums, and authorizes the exact import (D4).
5. The operator runs the V7 preflight, the dry run, the import and the V8 readback. They record IDs, revisions and times in the restricted log and a sanitized summary on #504.
6. Aaron runs the reader (local or hosted per D2) using the session script below. Admin records observations. Content defects go back to step 2; engineering defects go to Dev.

**Session-1 script (exploratory):**

- Use a **fresh browser profile**: onboarding → Today → today's Challenge.
- Open day 1 and skip the optional study.
- Exit on day 8 at screen 6, reload, then resume.
- Finish days 1–3 to earn D1, then check the Today announcement, View Discoveries and the Field Notebook.
- Save Scripture on days 1, 6 and 17, then open Saved Scripture.
- Open News and its category filters.
- Open the Month: calendar, coming-soon days, Welcome.
- Reread a completed day and confirm there is no double credit.
- Repeat with the **persistent profile** on later days to see natural releases.

### 5.5 Reset, cleanup and relaunch

| Need | Procedure |
| --- | --- |
| **Fresh or populated reader journeys** | Guest progress is local to the device and the origin ([Account & Progress](../release/r06-staging-preflight.md#build-profile)). Use a fresh browser profile (or clear site data) for fresh journeys and a persistent profile for populated ones. `localhost` and the hosted staging host have **separate** guest stores. |
| **Reversible suppression** (soft reset) | Set `withdrawn: true` on a month. This suppresses the month, its Challenges and its preview News immediately, without deleting reader history. Requires authorization. Clear it to restore. |
| **Correction** | Only before a day is released, or as a copy-only change after it. Keep every screen and block `_key`, slug and `_id` (they are resume and progress identities). Use E1's revision-guarded replace limited to `gh*` IDs, or a manual Studio edit. Bump `assetRevision` (v2) when Card art changes. |
| **Hard teardown** | Separate, explicit authorization only. Disarmed by default, as in `staging-fixtures.ts`. Delete by the exact manifest IDs in this order: months, News, Cards, series, Challenges, then the assets only Golden Harvest uses. Confirm that no non-Golden-Harvest document references them. |
| **Relaunch** | Re-import from the manifest (create-only). Same IDs re-attach earlier local guest progress. For a truly clean relaunch, either clear guest data or bump the Challenge namespace to `gh2-`. Month and preview-News IDs cannot change. **Never reuse `gh*` IDs for real teaching** (owner clarification on [#333](https://github.com/Bibleberry/Bibleberry/issues/333)). |
| **App evolution** | The manifest records `schemaBaselineSha`. Rerun the validator at every new accepted `main` that touches `studio/schemaTypes/**`, `src/gateway/**` or `src/cms/**`. Regenerate affected documents and import them as a correction. |

### 5.6 Content work compared with engineering

| Work | Kind | Owner |
| --- | --- | --- |
| Composition matrices, JSON generation, WEBP sourcing, artwork, manifests, validator runs | Content | Content agent, under Aaron |
| Approval of manifests, art rights and imports | Owner decisions | Aaron |
| **E1 corpus toolkit**: `corpus:validate` (V1–V6) and `corpus:staging` (dry run, V7 preflight, create-only apply, asset upload by checksum, V8 readback, revision-guarded scoped replace, disarmed scoped teardown), generalizing `staging-fixtures.ts` | Engineering (proposed, Level 2–3) | Dev scopes and dispatches; Review |
| **E2 (optional)** truthful reviewer role for Challenges and structured blocks (`technical_synthetic`), plus a guard that rejects it in production. Touches the security-sensitive release filter | Engineering (proposed, Level 3) | Dev; only if Aaron wants D1 settled structurally |
| **E3 (optional)** a documented and verified local staging-reader procedure (`wrangler dev` on a local R06 build with the existing read-only token from `.dev.vars`) | Engineering or documentation (proposed, Level 1–2) | Dev, if D2 chooses it |
| Memorization practice, the seven formats and their Finish rules, delivery for Foundations and Resources, non-monthly awards | Product decisions first; **not** Golden Harvest | Aaron and Alexis, then Dev |

---

## 6. Content generation specification

This is the repeatable specification for later agents. Version it in the corpus directory as `generation-spec.md` once D6 is decided.

### 6.1 Output package per tranche

```
golden-harvest/<tranche>/
  manifest.json      corpus id, generation (gh1), schemaBaselineSha, tranche, decision links,
                     documents[{_id,_type,slug?,date?,pattern?,screens?,blocks?,sha256}],
                     assets[{file,sha256,width,height,usedBy,rightsStatus}],
                     scriptureSources[{reference,sourceFile,sourceSha256}]
  source/<_id>.json  one Sanity-shaped document per file (editable source of truth)
  assets/*.png       original artwork, with checksums recorded in manifest.json
  build/<tranche>.ndjson   generated by the toolkit; never hand-edited
  validation/report.json   V1–V6 results
```

### 6.2 Challenge document skeleton

Field order is illustrative. Every array member carries `_key` and `_type`.

```json
{
  "_id": "gh1-2026-12-01",
  "_type": "challenge",
  "title": "The People Who Walked in Darkness",
  "slug": {"_type": "slug", "current": "gh-2026-12-01-people-who-walked-in-darkness"},
  "challengeType": "teaching",
  "withdrawn": false,
  "summary": "Representative test summary for archive views.",
  "primaryScripture": {"_type": "scriptureReference", "reference": "Isaiah 9:2–7", "translation": "WEBP",
    "textStatus": "provided", "passage": "<verbatim WEBP text>", "usageRightsConfirmed": true, "practiceStatus": "notConfigured"},
  "screens": [
    {"_key": "s01", "_type": "challengeScreen", "screenLabel": "Encounter", "heading": "A great light", "blocks": [
      {"_key": "s01b01", "_type": "scriptureBlock", "scripture": {"reference": "Isaiah 9:2", "translation": "WEBP",
        "textStatus": "provided", "passage": "<verbatim>", "usageRightsConfirmed": true, "practiceStatus": "notConfigured"}},
      {"_key": "s01b02", "_type": "richTextBlock", "body": [
        {"_key": "s01b02p1", "_type": "block", "style": "normal", "markDefs": [],
         "children": [{"_key": "s01b02p1c1", "_type": "span", "text": "…", "marks": []}]}]},
      {"_key": "s01b03", "_type": "statementBlock", "label": "Key idea", "text": "…"}
    ]},
    {"_key": "s02", "_type": "challengeScreen", "screenLabel": "Compare", "blocks": [
      {"_key": "s02b01", "_type": "comparisonBlock", "reviewStatus": "approved",
       "left": {"title": "…", "body": [/* Portable Text */]}, "right": {"title": "…", "body": [/* … */]}, "footer": "…"},
      {"_key": "s02b02", "_type": "visualCardsBlock", "reviewStatus": "approved",
       "cards": [{"_key": "c1", "_type": "visualCard", "title": "…", "body": "…"}]},
      {"_key": "s02b03", "_type": "connectedSequenceBlock", "reviewStatus": "approved", "cycle": false,
       "steps": [{"_key": "st1", "_type": "sequenceStep", "title": "…", "body": "…"},
                 {"_key": "st2", "_type": "sequenceStep", "title": "…", "body": "…"}], "conclusion": "…"},
      {"_key": "s02b04", "_type": "reflectionBlock", "reviewStatus": "approved", "question": "…",
       "choices": [{"_key": "ch1", "_type": "reflectionChoice", "label": "…", "prompt": "…"},
                   {"_key": "ch2", "_type": "reflectionChoice", "label": "…", "prompt": "…"}], "closing": "…"},
      {"_key": "s02b05", "_type": "optionalStudyBlock", "reviewStatus": "approved", "title": "…", "body": [/* … */],
       "scriptures": [{"_key": "os1", "_type": "scriptureReference", "reference": "…", "translation": "WEBP",
         "textStatus": "referenceOnly", "usageRightsConfirmed": false, "practiceStatus": "notConfigured"}]},
      {"_key": "s02b06", "_type": "prayerBlock", "paragraphs": ["…", "…"]}
    ]}
  ],
  "companionLinks": [{"_key": "l1", "_type": "companionLink", "provider": "podcast", "label": "…",
    "availability": "Test metadata only · No link supplied"}],
  "editorialReview": {"sourceTitle": "Golden Harvest synthetic test corpus · 2026-12-01",
    "adaptationReviewed": true, "reviewedBy": "<per D1>", "reviewedAt": "<real UTC instant of the D1 review>",
    "reviewNotes": "SIMULATED SYNTHETIC ELIGIBILITY: Golden Harvest representative test content for private staging. Not editorial or theological approval."}
}
```

The `editorialReview` values and every `reviewStatus: "approved"` are placeholders that are **valid only under D1-b**. Under D1-a they stay `false`/`proposed` until Alexis actually reviews. Do not include `importProvenance`; it is BerryMark-only and would force `berrymark-challenge-*` IDs. Do not include `releaseAt` on calendar-slotted Challenges.

### 6.3 Month, Card and News essentials

- **Month.**
  - `_id: "month-YYYY-MM"`; `yearMonth`, `year` and `month` consistent with it; `title`; `subtitle` (includes the test-content notice).
  - `editorialStatus: "scheduled"`; `withdrawn: false`.
  - `editorialReview{reviewedBy, reviewerRole: "technical_synthetic", reviewedAt}`.
  - `introduction{previewScreens[] (at least 1, each with blocks), welcomeScreen{…, ctaLabel}}`. Introduction blocks may only be `statementBlock`, `richTextBlock` or `scriptureBlock`.
  - `slots[]`: exactly N slots with `_key` `day-DD`, `dayOfMonth`, `date`, `slotStatus: "scheduled"` and a weak `challenge` reference.
  - `rosterFinalization{isFinalized: true, rosterVersion: 1, finalizedAt, finalizedBy, finalizedChallengeIds[], priorRosters: []}`.
  - `discoveries[]{_key, _type: "monthlyDiscovery", discoverySlug (lowercase-hyphenated), title, qualifyingChallenges[] (weak references, unique, a subset of the roster), card (weak)}`.
  - `fullMonthCard{title, card (weak)}`; no `reservedCardId`.
  - September only: `rosterVersion: 2`; one `withdrawn` slot with `withdrawalReason`; `priorRosters[{rosterVersion: 1, finalizedChallengeIds, supersededAt, reason}]`.
- **Scripture Card.** All fields in [`scriptureCard.ts`](../../studio/schemaTypes/documents/scriptureCard.ts): `title`, `slug`, `artwork{asset}`, `assetRevision`, `illustrationAlt`, `accessibleTranscription`, `scriptureCitation{book, reference, translation, usageRightsConfirmed}`, `theologicalThemes`, `keywords`, `rightsAndAttribution{attribution, rightsStatus, usageRightsConfirmed}`, `cardCategory`, `plannedYearMonth`, `shareEligible`, `editorialStatus: "approved"`, `withdrawn: false`, `editorialReview{…technical_synthetic}`.
- **News.** `title`; `slug`; `category`; `summary`; `body` (required); optional `coverImage{asset, alt}`; `publishOnDate`; `relatedMonth` (weak; required for `monthlyPreview`); `editorialReview{…technical_synthetic}`; `withdrawn`. Omit `sourceSnapshot`.

### 6.4 Scripture rules

- **Use WEBP only for quoted text.** Take it verbatim from the official eBible.org WEBP distribution (record the file, version and date, and its SHA-256). **Never let a model reproduce Scripture from memory.** The validator compares every passage against the source.
- Use the translation label `WEBP` everywhere, so that Saved Scripture de-duplication works as designed.
- Reference-only items use `textStatus: "referenceOnly"` with no `passage`. Use `translation: "WEBP"` for citations of WEBP verses.
- Do not quote other translations (NIV, ESV, NASB and others), even inside teaching text.
- References use en dashes (`Isaiah 9:2–7`). Book names are spelled out in full.
- `practiceStatus: "configured"` appears only on memorization days and only with provided text.

### 6.5 Writing rules

- **Content reads as plausible, mainstream, non-controversial test teaching.** It must not imitate Alexis's voice or claim to be her teaching. No real-person quotations beyond Scripture. No invented statistics, history or original-language claims stated as fact. Original-language words are illustrative, with a transliteration.
- **Hit the matrix's word-count targets within ±20 %.** Vary sentence and paragraph length. Each Challenge has a coherent point that links to the month's arc and its discovery theme.
- **Portable Text:** every span has `_key`, `text` and `marks`; every link `href` is http or https. No empty blocks.
- **URLs:** only those Aaron has approved (D5) are allowed in companion links or text links. Otherwise use `availability` metadata. Never invent social or media URLs.
- **Keys:** use deterministic `_key` values (`sNN`, `sNNbNN`, …), unique among siblings and never changed after import.
- **Never** emit `drafts.` or `versions.` IDs, `importProvenance`, `releaseAt` on slotted Challenges, unknown fields, or any label containing "Alexis".

### 6.6 Validation checks

| ID | Check | Tool |
| --- | --- | --- |
| V1 | JSON parses; IDs are in the namespace allowlist; no `drafts.` or `versions.`; no `.` in Challenge IDs; sibling keys unique; dates and slots correct | E1 `corpus:validate` |
| V2 | Studio `validateDocument` gives **zero errors** for every document, with a mock client built from the corpus that answers the published-perspective Card and Challenge checks | E1, reusing the `studio/tests` patterns |
| V3 | Gateway: `validateAndProjectChallenge` passes for each Challenge. Month detail and preview project correctly on each day's `authorizedLocalDate`. Library summaries project for historical months. News projects. `evaluateMonthProgress` earns each discovery **exactly** when its qualifying set completes, and the full-month Card at the full active roster | E1, reusing `scripts/r08a-monthly-fixtures.ts` patterns |
| V4 | The reader zod mapper (`mapChallenge`) accepts each projected Challenge | E1 |
| V5 | `evaluateReadiness` gives `checksPass` per month on the simulated published perspective | E1, with the read-only readiness client |
| V6 | Policy lint: no "Alexis" labels; translation labels consistent; passages match their source checksums; rights flags consistent; composition matches the manifest matrix (screen and block counts per day); asset checksums match | E1 |
| V7 | **Live and read-only:** draft-visible operator preflight in the raw perspective. Zero collisions on every Golden Harvest ID, slug, month, `plannedYearMonth` and asset filename; all reserved identities ([§4](#4-identifiers-references-and-assets)) intact; no `versions.**` or `system.release` | E1 preflight, modelled on [Drifting Comet Track B](drifting-comet-stage-a1-preflight.md#23-track-b--draft-visible-operator-inventory--immediate-pre-write-collision-clearance-sanity_operator_read_token--required-immediately-before-stage-a1) |
| V8 | **After import:** raw readback matches the manifest exactly; published state; Studio readiness report `checksPass`; gateway smoke of `/api/months/:ym`, `/api/challenges/:slug` for released and unreleased days, `/api/library/months` and `/api/news` | E1, plus the reader route chosen in D2 |

---

## 7. Safe delivery and verification boundaries

- **Targets.** Write only to project `80016lrq`, dataset `staging`, with the tool pinned to that target. Never touch `production`. Never create a dataset. Run no bare `sanity` CLI mutation (the CLI defaults to `production`).
- **Credentials.** Use only existing credentials, read from environment variables in a protected local shell. Never put a token in arguments, logs or chat. No new or rotated tokens without a separate decision. The local reader route (D2-L) uses the existing **read-only** Viewer token, never a write token.
- **Preserve existing data:** the #63 fixtures, the R08A offline identities, #333's reserved January identities and evidence, and #335's formal acceptance scope. Golden Harvest does not perform #333's withdrawal, correction or recovery rehearsal.
- **Exploratory testing is not formal acceptance.** Hands-on testing against Golden Harvest content (local or hosted) is exploratory. It gives **no** evidence for A2/A5, Alpha B (#335) or M1a, and must not be reported as hosted or live acceptance.
- **Clock.** No fake clock, and no timezone header manipulation to unlock content. In the local route the Worker uses **the operator machine's clock as server time**, so never change that clock. Local runs are never hosted evidence.
- **Assets.** Upload only original test art, and assume it can be viewed by URL ([§3.6](#36-scripture-cards-and-artwork)).
- **Authority stays separate.** No production publishing, deployment, settings, permissions, spending or Access changes. Content approval, product decisions and engineering dispatch are separate decisions with their own owners.

---

## 8. Decisions and next actions

| ID | Decision or action | Options (recommendation first) | Owner | Needed by |
| --- | --- | --- | --- | --- |
| **D1** | Challenge eligibility for test content (B1) | **(b)** Under Aaron's explicit authorization, made with Alexis informed because the fields name her, adopt a *staging-only technical synthetic eligibility* convention. It matches the precedent of the #63 fixtures ([`stagingAcceptanceFixtures.ts`](../../src/gateway/fixtures/stagingAcceptanceFixtures.ts), "Aaron Waid (technical synthetic approval)", "SIMULATED SYNTHETIC ELIGIBILITY"). Set `adaptationReviewed: true` and structured blocks to `approved` with truthful `reviewedBy`/`reviewNotes` and the real time of Aaron's technical review of each tranche. This **changes the 28 November Drifting Comet decision for this corpus only** and must be recorded as such. **(a)** Alexis genuinely reviews every test Challenge. Truthful but a bottleneck. **(c)** Implement E2 first. Structurally cleanest, but slower. | Aaron (Alexis informed or consulted) | Before generation is finalized |
| **D2** | Reader route | **(L)** For early exploration, run locally against `staging`: a local R06 build served by `wrangler dev --config wrangler.staging.jsonc` with the existing read-only token. It is the same gateway code and dataset, and is unverified with a live token (E3). Plus **(H)** the hosted deployment under #334 when separately authorized. | Aaron; Dev for #334 and E3 | Before the first hands-on session |
| **D3** | Import mechanism | **(a)** The E1 guarded importer. **(b)** Interim: Sanity CLI `dataset import --missing` for Tranche 1 only, after V1–V6 pass. | Aaron; Dev | Before the T1 import |
| **D4** | Staging write authorization | Name the operator and existing credential, the exact manifest IDs and assets, and the permitted actions (create; revision-guarded replace of `gh*`; month withdraw and restore; teardown requires separate approval) | Aaron | Per tranche |
| **D5** | Rights | WEBP passages with `usageRightsConfirmed: true` (WEBP is public domain, per the [Scripture decision](../product/biblical-discovery-and-scripture.md#2-scripture-translation-deliberate-webp-choice)); acceptance of art by exact checksum; any approved external URLs | Aaron | Before the T1 import |
| **D6** | Where the source lives | **`docs/testing/golden-harvest/`** in this public repository, or a private store | Aaron | Before the first corpus PR |
| **D7** | What readers see in January 2027 | **(a)** #333 proceeds as planned, and Golden Harvest continues from February. **(b)** Revise #333 so its January month uses Golden Harvest-style rich content (a #333 scope change). **(c)** January stays empty, which tests the no-current-month state. | Aaron with Dev (#333) | About 20 December |
| **D8** | Month and date plan and namespace | September to December 2026; `gh1`; optionally February 2027 | Aaron | With T0 |
| **D9** | Content-generation agent | Aaron's choice. Publisher stays deferred ([#502](https://github.com/Bibleberry/Bibleberry/issues/502), PR #505 closed by owner) | Aaron | With T0 |
| N1 | Scope and dispatch E1 (and E2 or E3 if chosen) | — | Dev | After D1–D3 |
| N2 | Generate and validate Tranche 1; open the corpus PR `Refs #504` | — | Content agent | After D6 and E1's validator |
| N3 | Guide hands-on session 1 and record observations | — | Admin | After T1 |

---

## 9. Sources, evidence, assumptions and limits

### 9.1 Inspected evidence

All at `dae1f8aa5be028c9acee69523697a7294290f13d`:

- **Schema:** `studio/schemaTypes/**` (documents, objects, `fields.ts`, `monthlyHelpers.ts`), `studio/sanity.config.ts`, `studio/package.json`, `studio/tests/*`.
- **Gateway:** `src/gateway/{query,projection,monthlyProjection,handler,localRelease,worker}.ts`, `src/gateway/fixtures/*`.
- **Reader mapping and rendering:** `src/cms/sanity/{types,mapChallenge}.ts`, `src/cms/reader/*`, `src/components/challenge/*`, `src/scriptureCapture/validation.ts`.
- **Reader shell and features:** `src/readerShell/**`, `src/shelf/{types,policy}.ts`, `src/components/{month,news,notebook,savedScripture}/*`, `src/lib/libraryMonthSearch.ts`.
- **Scripts and configuration:** `scripts/{staging-fixtures,r08a-monthly-fixtures}.ts`, `scripts/release/*`, `scripts/ci/check-scope.mjs`, `wrangler.staging.jsonc`, `package.json`.
- **Documents:** [CMS architecture](../architecture/content-management-and-publishing.md), [approved reader specification](../product/2026-11-08-approved-reader-experience-and-month-screen.md), [roadmap](../product/application-development-roadmap.md), [current status](../project/current-status.md), [R06 audit](../project/r06-production-implementation-audit.md), [Scripture and Discovery](../product/biblical-discovery-and-scripture.md), [R04/R10 matrix](r04-r10-finish-resume-matrix.md), [Drifting Comet A0](drifting-comet-stage-a0.md) and [A1 preflight](drifting-comet-stage-a1-preflight.md), [R06 staging preflight](../release/r06-staging-preflight.md), [R05 runbook](../architecture/r05-stage3-infrastructure-runbook.md), [handoff standard](../ai-operations/handoff-standard.md).
- **Issues and PRs, with comments:**
  - [#504](https://github.com/Bibleberry/Bibleberry/issues/504) and [#506](https://github.com/Bibleberry/Bibleberry/issues/506) (including the Admin finalization comment).
  - [#502](https://github.com/Bibleberry/Bibleberry/issues/502) and [#505](https://github.com/Bibleberry/Bibleberry/pull/505) (closed without merge; Publisher deferred by Aaron on 2026-12-01).
  - [#328](https://github.com/Bibleberry/Bibleberry/issues/328) (automated Full M1 guest-web PASS by Review; owner M1a pending).
  - [#333](https://github.com/Bibleberry/Bibleberry/issues/333) (January 2027 reserved; 30 November owner clarification on placeholder teaching and cleanup).
  - [#334](https://github.com/Bibleberry/Bibleberry/issues/334), [#335](https://github.com/Bibleberry/Bibleberry/issues/335).
  - [#480](https://github.com/Bibleberry/Bibleberry/issues/480): the Admin continuity supplement assigns guidance of owner-run hands-on testing to Admin.

### 9.2 Assumptions and limits

- **No live inspection.** No live Sanity, Cloudflare or Access state was inspected; this assessment had no credentials. Staging contents and privacy are known only from the dated 2026-11-29 Drifting Comet observation (6 #63 fixtures; no month, Card or News documents). Current contents, the deployed Worker version, and whether #333 has written anything since then are **unverified**.
- **Nothing was executed.** No validator, test, build or import was run. Statements about validation behavior come from reading the source. The Sanity CLI flags (`--missing`, `_sanityAsset`) and public CDN access to assets come from Sanity's documented behavior and must be checked against the pinned versions before use.
- **Estimates** assume an agent-days model with prompt decisions and normal Review turnaround. Holidays at the end of December may compress the useful December window.
- **"Implemented"** means present in source with accepted automated evidence. It does not mean accepted against live content.
- **Incidental finding, source reading only and not executed.** [`newsArticle.ts`](../../studio/schemaTypes/documents/newsArticle.ts) builds `body` with `portableTextField`, which carries `Rule.required().min(1)` ([`fields.ts`](../../studio/schemaTypes/fields.ts)). Meanwhile the [Drifting Comet A1 runbook §3](drifting-comet-stage-a1-preflight.md#3-revised-january-2027-document-manifest-35-documents--2-assets) says to omit `body` from `news-preview-2027-01`. If Studio enforces this, the #333 operator would see a validation error at publish. Recorded for Dev to route to #333; not acted on here.
