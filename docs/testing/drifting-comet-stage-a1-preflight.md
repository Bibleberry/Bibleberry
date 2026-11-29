# Drifting Comet · Stage A1 Preflight, January 2027 Manifest & Execution Procedure

[Issue #333](https://github.com/Bibleberry/Bibleberry/issues/333) · [Stage A0 proposal (PR #362)](drifting-comet-stage-a0.md) · [Preserved March 2027 CSV](drifting-comet-march-2027-roster.csv) · [Approved January 2027 CSV](drifting-comet-january-2027-roster.csv)

**Verified base `main`:** `21d1bf18c4513228b41710db314d6fd2d093b7e5`  
**Continuation branch:** `docs/issue-333-drifting-comet-preflight`  
**Owner calendar decision (November 28, 2026 ET):** **January 2027 (`2027-01`)** approved as the proposed synthetic staging publication month.  
**Owner editorial-review decision (November 28, 2026 ET):** Retain the existing Challenge editorial review requirement; prepare all 31 synthetic Challenges for **genuine review by Alexis** rather than circumventing the requirement.  
**Authorization boundary:** This document and its companion roster/artwork files are **preparation only**. No Sanity writes, asset uploads, publication, credential changes, or Cloudflare deployments are authorized yet. Separate explicit owner approval is required before Stage A1 execution. Internal alpha gates **A2** and **A5** remain **NOT VERIFIED**.

> **Assignment continuity:** Accepted Stage A0 deliverables ([drifting-comet-stage-a0.md](drifting-comet-stage-a0.md) and [drifting-comet-march-2027-roster.csv](drifting-comet-march-2027-roster.csv)) are preserved unchanged for audit history. Originating Issue [#333](https://github.com/Bibleberry/Bibleberry/issues/333) awaits Development Management and Planning reconciliation to restore its active status under the existing Drifting Comet identity.

---

## 1. Calendar Decision & Dated Rehearsal Schedule (`2027-01`)

Re-evaluating the Stage A0 March 2027 proposal on November 28, 2026 ET (`America/New_York`) showed that March 2027 defers live advance preview to February 27, 2027 (91 days) and historical/withdrawal evidence to April 1, 2027 (124 days). Because the dated read-only staging observation (Section 2) found zero monthly, Card, or News documents in `staging`, **January 2027 (`2027-01`, 31 days)** was approved as the target rehearsal calendar:

- Delivers the complete natural live lifecycle **59 days sooner** than March 2027 (`2027-02-01` vs `2027-04-01`).
- Provides ~4 weeks (`2026-11-29` through `2026-12-27`) for Issue `#333` reconciliation, Alexis's genuine Challenge review, Aaron's artwork-rights approval, Stage A1 authorization, manual 35-document authoring, and live pre-preview fail-closed proof before `2026-12-28`.
- Exercises the deterministic year-boundary advance preview rule (`computeAdvancePreviewStartDate(2027, 1) === "2026-12-28"`).

### Dated Observation Schedule (`America/New_York` Primary Replay)

Use authoritative server time and the reader-local civil date (`America/New_York` primary replay; record UTC timestamp and effective IANA timezone for every observation). Never introduce a fake-clock override or claim offline tests as hosted proof.

| Reader-local civil date (ET) | Lifecycle milestone | Evidence to collect (on separately authorized Alpha B staging candidate) |
| --- | --- | --- |
| Target `2026-12-01` – `2026-12-20` *(before Dec 27)* | Stage A1 authoring, review, scheduling & copy correction | Manually author and publish all 35 docs + 2 approved PNGs in `/staging`; verify Studio readiness `checksPass` (`scheduled`, `publishedSynced`); execute copy-only Day 01 correction and reversal with revision trace. |
| Any date through `2026-12-27` | Pre-preview fail-closed | `GET /api/months/2027-01/preview`, `GET /api/months/2027-01`, and guessed Challenge slugs return neutral `404` (Worker log `contentUnavailable`, `stage: "releaseGate"`, `reason: "notYetReleased"` for month routes); `news-preview-2027-01` is absent from `GET /api/news`. |
| `2026-12-28` – `2026-12-31` | Advance preview window | `GET /api/news?category=monthlyPreview` returns `news-preview-2027-01` linking to `2027-01`. `GET /api/months/2027-01/preview` returns `phase: "advancePreview"`, preview screen only, and 31 `comingSoon` slots without slugs/IDs. `GET /api/months/2027-01` remains `404`; Welcome, discoveries, and Card metadata stay withheld. |
| `2027-01-01` | Active Month Day 01 | `GET /api/months/2027-01` returns `phase: "active"`, Welcome screen, Day 01 `available`, Days 02–31 `comingSoon` (no slugs/IDs). Direct Day 02 slug returns `404`. Finish Day 01 once → thematic progress `1/2`, zero Card artwork. |
| `2027-01-02` | Active Month Day 02 & thematic Card | Day 02 unlocks. Same guest Finishes Day 02 → `card-drifting-comet-2027-01-thematic` earned (`earnedCard` returned); full-month Card stays withheld. Fresh guest verifies unearned Card metadata remains withheld. |
| `2027-01-31` or later | Full-month Card | Day 31 unlocks. Completing all 31 distinct released Challenges earns `card-drifting-comet-2027-01-full`. |
| `2027-02-01` or later | Historical month, Library & authorized withdrawal | `GET /api/months/2027-01` returns `phase: "historical"`; `GET /api/library/months` includes `2027-01`. Then, under separate action authorization, exercise whole-month `withdrawn = true` (verify month, Challenge, and preview-News suppression + `Cache-Control: no-store`) and authorized recovery (`withdrawn = false`). |

### Evidence Classification

| Evidence class | Scope under `2027-01` |
| --- | --- |
| **Obtainable immediately** *(on authorized Stage A1 authoring/publish day)* | Manual Studio authoring of 35 docs + 2 approved PNGs in `/staging`; production isolation; preservation of all 6 `#63` fixtures; live Studio form validation & readiness inspector (`checksPass`, `scheduled`, `publishedSynced`); copy-only Day 01 correction & reversal trace; **live pre-preview fail-closed gateway checks** (before `2026-12-28`); separated Viewer verification and fresh draft-visible operator collision clearance. |
| **Requiring real civil-date transitions** *(real server UTC; no fake clock)* | `2026-12-28` advance preview launch; `2027-01-01` active launch & Day 01 unlock; `2027-01-02` Day 02 unlock & thematic Card earning; `2027-01-31` Day 31 unlock & full-month Card earning; `2027-02-01` historical Library & post-historical withdrawal/recovery. *(Legitimate Option 1C cross-timezone check: on a boundary evening UTC, comparing `X-Bibleberry-Timezone: America/New_York`, `Pacific/Kiritimati`, and `Pacific/Niue` observes genuine server-enforced reader-local date differences without clock manipulation.)* |
| **Obtainable via offline, time-controlled tests** *(labeled offline only)* | All four calendar lengths (`2096-02` 29-day leap Feb, `2098-02` 28-day Feb, `2098-03` 31-day March + `Feb 27` preview rule, `2098-04` 30-day April), exact boundary embargo, DST/fallback timezones, `earnedCard` fail-closed rules, formal `rosterVersion: 2` slot withdrawal, upstream timeout, and structured diagnostics. |
| **Must remain UNVERIFIED until actual date boundary occurs** | Live hosted advance preview (`2026-12-28`), active launch (`2027-01-01`), Day 02 thematic unlock (`2027-01-02`), full-month Card earning (`2027-01-31`), and historical Library + post-historical withdrawal/recovery (`2027-02-01`). Under `2027-01`, the March-specific `Feb 27` preview date and 28/29/30-day live calendars remain live-unobserved (covered offline). |

---

## 2. Sanitized Live Read-Only Preflight Evidence & Operator Instructions

### 2.1 Dated Read-Only Preflight Observation (`2026-11-29T02:54–02:55Z`)

**Important boundary:** The table below records a **dated point-in-time read-only observation** executed on `2026-11-29T02:54–02:55Z` (`2026-11-28 21:54–21:55 EST`) using an existing authorized Sanity CLI `Administrator` session on project `80016lrq` plus an unauthenticated HTTP GET privacy probe (strictly read-only metadata queries against `staging`; zero `production` document queries; zero writes; zero credential changes). **It is NOT permanent authorization and NOT standing collision clearance for future Stage A1 writes.** Fresh draft-visible operator clearance (Section 2.3) is mandatory immediately before any authorized Stage A1 write begins.

| Check | Status (as of `2026-11-29T02:55Z`) | Sanitized Observed Result |
| --- | :---: | --- |
| **Sanity project & dataset count** | **PASS (dated)** | Project `80016lrq` had exactly **two** datasets: `production` and `staging`. No third dataset (`berrymark-development`) existed. |
| **Dataset privacy (`staging` & metadata check)** | **PASS (dated)** | `sanity datasets visibility get staging --project 80016lrq` returned **`private`** (project metadata for `production` also returned **`private`**). Direct unauthenticated HTTP GET to `https://80016lrq.api.sanity.io/v2026-11-01/data/query/staging?query=count(*)` returned `{"result":0}` (and `count(*[_type=="challenge"])` returned `0`), versus `17` published docs (`12` `system.*` + `5` published fixtures) when authenticated. |
| **Workspace identity & separation** | **PASS** | `studio/sanity.config.ts` separates `/production` (**Bibleberry Production**) and `/staging` (**Bibleberry Staging**). `studio/sanity.cli.ts` defaults to **`production`** — never run bare CLI mutations. `wrangler.staging.jsonc` pins `80016lrq` / `staging` / `2026-11-01`. Configured CORS origins on `80016lrq`: `http://localhost:3333` and `http://localhost:3000` (local Studio at `http://localhost:3333/staging` is already allowed; `127.0.0.1:3333` and any hosted Studio origin are not currently listed). |
| **Principals & visibility** | **OBSERVED (Admin) / NOT RUN (Viewer token)** | Two project principals existed: the owner `Administrator` account and the `Bibleberry Staging Gateway (Robot)` `Viewer` principal. Authenticated `Administrator` raw-perspective inventory returned both published and draft documents (`5` published + `1` draft non-system doc), while published-perspective inventory hid the draft. `SANITY_READ_TOKEN` (the `Viewer` robot token) was absent locally, so Viewer verification (Section 2.2) remains **NOT RUN**. |
| **ID, slug, date, asset & release collisions** | **OBSERVED CLEAR (dated — re-verify before A1)** | Full raw-perspective metadata inventory of `staging` found **0** `monthlyPublication`, **0** `scriptureCard`, **0** `newsArticle`, **0** `sanity.imageAsset`/`sanity.fileAsset`, **0** `system.release`, **0** `versions.**`, and **0** R08A far-future docs (`2096-02`/`2098-*`). Zero collisions for `2027-01` at observation time; must be re-cleared immediately before Stage A1 writes via Section 2.3. |
| **Preserved existing synthetic fixtures** | **OBSERVED (dated — re-verify before A1)** | Exactly **6** non-system documents existed in `staging` — the `#63` / R05 Stage 3B synthetic acceptance fixtures (`1` `challengeSeries`, `4` published `challenge` docs, and `1` draft-only `challenge` doc `drafts.r05-3b-challenge-d-draft` under the `r05-3b-*` namespace). **Preserve all 6 untouched.** *(Exact unrelated revisions belong in the restricted operator record.)* |

### Operator Caveats (`@sanity/cli` 8.25.0)

1. `sanity documents query --api-version 2026-11-01` defaults to `perspective=published` (hiding `drafts.*`) and provides no `--perspective` CLI flag; use the env-reading Node HTTP GET commands below (`perspective=raw` on `v2026-11-01`) rather than bare `sanity documents query`.
2. `sanity documents query ... --anonymous` still sent the local CLI session token in `@sanity/cli` 8.25.0; verify dataset privacy using unauthenticated `curl` (no token) plus `sanity datasets visibility get staging --project 80016lrq`.

### Security Rules for All Authenticated Operator Commands

- **Never** expand tokens into command-line arguments (no `curl -H "Authorization: Bearer ${TOKEN}"`, no `--token` flags). Every authenticated command below uses a **single-quoted `node - <<'NODE'` heredoc** that reads its existing token exclusively from `process.env`, so no secret ever appears in process `argv` (`/proc/<pid>/cmdline`, `ps`) or shell tracing (`set -x`), and no token or upstream error body is ever printed.
- **Never** create, rotate, or escalate Sanity credentials under this runbook; use only already-authorized credentials in a protected local operator shell.
- **Fail closed unconditionally:** A missing credential, network/timeout error, non-200 HTTP status, Sanity API error payload, malformed JSON, unexpected response shape, missing draft visibility, missing preserved `#63` fixture, or unresolved collision MUST produce **`HOLD`** (exit code `1`), never `CLEAR`.

### 2.2 Track A — Staging Gateway Viewer Verification (`SANITY_READ_TOKEN` · `NOT RUN`)

**Responsibility:** Establish the Staging Gateway `Viewer` robot token's intended read capability against `80016lrq / staging` and record its actual visibility limitation (`published_only` vs `raw_drafts_visible`).

> **Hard boundary:** The Staging Gateway `Viewer` token may have published-only visibility (`draftFixtureCount === 0`). **Track A can NEVER grant Stage A1 collision clearance (`CLEAR`), even when it exits 0.** Comprehensive collision clearance and `#63` draft-fixture preservation belong exclusively to Track B (Section 2.3).

Run in a protected local operator shell with existing `SANITY_READ_TOKEN` exported:

```sh
# A1. Run existing R08A-4A read-only probes with the Staging Gateway Viewer token (zero writes)
node --experimental-strip-types scripts/r08a-monthly-fixtures.ts --preflight --check-live-groq

# A2. Verify Viewer token baseline read capability & actual draft-visibility limit (zero writes; never grants collision CLEAR)
node - <<'NODE'
const token = process.env.SANITY_READ_TOKEN?.trim();
if (!token) {
  console.error('HOLD: SANITY_READ_TOKEN is unset.');
  process.exit(1);
}

const endpoint = new URL('https://80016lrq.api.sanity.io/v2026-11-01/data/query/staging');
const publishedIds = [
  'r05-3b-series-acceptance',
  'r05-3b-challenge-a-released',
  'r05-3b-challenge-b-future',
  'r05-3b-challenge-c-unreviewed',
  'r05-3b-challenge-f-unapproved-block',
];
const draftIds = ['drafts.r05-3b-challenge-d-draft'];
const query = '{ "publishedFixtureIds": *[_id in $publishedIds]._id, "draftFixtureIds": *[_id in $draftIds]._id }';

endpoint.searchParams.set('perspective', 'raw');
endpoint.searchParams.set('query', query);
endpoint.searchParams.set('$publishedIds', JSON.stringify(publishedIds));
endpoint.searchParams.set('$draftIds', JSON.stringify(draftIds));

let res;
try {
  res = await fetch(endpoint, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
} catch (err) {
  console.error(`HOLD: Viewer query network/timeout error (${err?.name || 'Error'}).`);
  process.exit(1);
}

if (!res.ok) {
  await res.body?.cancel().catch(() => undefined);
  console.error(`HOLD: Viewer query failed with HTTP ${res.status}.`);
  process.exit(1);
}

let payload;
try {
  payload = await res.json();
} catch {
  console.error('HOLD: Viewer query returned invalid JSON.');
  process.exit(1);
}

if (!payload || typeof payload !== 'object' || Array.isArray(payload) || 'error' in payload || !('result' in payload)) {
  console.error('HOLD: Viewer query returned Sanity API error or missing result.');
  process.exit(1);
}

const r = payload.result;
if (
  !r || typeof r !== 'object' || Array.isArray(r) ||
  !Array.isArray(r.publishedFixtureIds) || !Array.isArray(r.draftFixtureIds) ||
  !r.publishedFixtureIds.every(x => typeof x === 'string') ||
  !r.draftFixtureIds.every(x => typeof x === 'string')
) {
  console.error('HOLD: Viewer query returned unexpected result shape.');
  process.exit(1);
}

const missingPublished = publishedIds.filter(id => !r.publishedFixtureIds.includes(id));
if (missingPublished.length > 0) {
  console.error(`HOLD: Viewer token missed ${missingPublished.length} expected published #63 fixture(s).`);
  process.exit(1);
}

const draftVisible = r.draftFixtureIds.includes('drafts.r05-3b-challenge-d-draft');
console.log(JSON.stringify({
  status: 'VIEWER_VERIFIED_NOT_COLLISION_CLEAR',
  verifiedAtUtc: new Date().toISOString(),
  publishedFixtureCount: r.publishedFixtureIds.length,
  draftFixtureCount: r.draftFixtureIds.length,
  viewerVisibility: draftVisible ? 'raw_drafts_visible' : 'published_only',
  collisionClearanceGranted: false,
}));
NODE
```

### 2.3 Track B — Draft-Visible Operator Inventory & Immediate Pre-Write Collision Clearance (`SANITY_OPERATOR_READ_TOKEN` · Required Immediately Before Stage A1)

**Responsibility:** Performed by an authorized operator using an existing **draft-visible** read credential (`SANITY_OPERATOR_READ_TOKEN`, never a published-only Viewer token and never newly minted without separate authorization). Proves **both**:

1. **Actual live draft visibility & `#63` fixture preservation:** All **6** preserved `#63` fixtures — specifically including draft-only `drafts.r05-3b-challenge-d-draft` — MUST be returned in `perspective=raw`. If `drafts.r05-3b-challenge-d-draft` is absent, this check **fails closed with `HOLD`** so a published-only token can never produce `CLEAR`.
2. **Comprehensive fresh raw-perspective collision clearance:** Zero collisions across all 4 deterministic base IDs + 4 `drafts.*` IDs, all 34 exact `2027-01` Challenge/News/Card slugs, `yearMonth == "2027-01"`, `plannedYearMonth == "2027-01"`, both PNG filenames, `versions.**`, and `system.release`.

Run immediately before any authorized Stage A1 write in a protected local operator shell with existing `SANITY_OPERATOR_READ_TOKEN` exported:

```sh
# B1. Fresh raw-perspective draft-visibility, #63 preservation, and 2027-01 collision clearance (zero writes)
node - <<'NODE'
const token = process.env.SANITY_OPERATOR_READ_TOKEN?.trim();
if (!token) {
  console.error('HOLD: SANITY_OPERATOR_READ_TOKEN is unset.');
  process.exit(1);
}

const endpoint = new URL('https://80016lrq.api.sanity.io/v2026-11-01/data/query/staging');
const month = '2027-01';
const expectedBaselineIds = [
  'r05-3b-series-acceptance',
  'r05-3b-challenge-a-released',
  'r05-3b-challenge-b-future',
  'r05-3b-challenge-c-unreviewed',
  'drafts.r05-3b-challenge-d-draft',
  'r05-3b-challenge-f-unapproved-block',
];
const baseIds = [
  'month-2027-01',
  'news-preview-2027-01',
  'card-drifting-comet-2027-01-thematic',
  'card-drifting-comet-2027-01-full',
];
const ids = [...baseIds, ...baseIds.map(id => `drafts.${id}`)];
const slugs = [
  ...Array.from({ length: 31 }, (_, i) => `drifting-comet-2027-01-day-${String(i + 1).padStart(2, '0')}`),
  'drifting-comet-2027-01-preview',
  'drifting-comet-2027-01-thematic',
  'drifting-comet-2027-01-full',
];
const filenames = [
  'drifting-comet-2027-01-thematic-v1.png',
  'drifting-comet-2027-01-full-v1.png',
];

const query = `{
  "baselineIds": *[_id in $expectedBaselineIds]._id,
  "collisions": *[
    _id in $ids ||
    (_type == "monthlyPublication" && yearMonth == $month) ||
    (_type == "scriptureCard" && plannedYearMonth == $month) ||
    (_type == "newsArticle" && relatedMonth._ref in $ids) ||
    slug.current in $slugs ||
    (_type == "sanity.imageAsset" && originalFilename in $filenames)
  ]{ _id, _rev, _type },
  "releaseVersions": *[_id in path("versions.**")]{ _id, _rev, _type },
  "activeReleases": *[_type == "system.release"]{ _id, state },
  "nonSystemCount": count(*[!(_type match "system.*")])
}`;

endpoint.searchParams.set('perspective', 'raw');
endpoint.searchParams.set('query', query);
endpoint.searchParams.set('$expectedBaselineIds', JSON.stringify(expectedBaselineIds));
endpoint.searchParams.set('$month', JSON.stringify(month));
endpoint.searchParams.set('$ids', JSON.stringify(ids));
endpoint.searchParams.set('$slugs', JSON.stringify(slugs));
endpoint.searchParams.set('$filenames', JSON.stringify(filenames));

let res;
try {
  res = await fetch(endpoint, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
} catch (err) {
  console.error(`HOLD: Operator preflight network/timeout error (${err?.name || 'Error'}).`);
  process.exit(1);
}

if (!res.ok) {
  await res.body?.cancel().catch(() => undefined);
  console.error(`HOLD: Operator preflight failed with HTTP ${res.status}.`);
  process.exit(1);
}

let payload;
try {
  payload = await res.json();
} catch {
  console.error('HOLD: Operator preflight returned invalid JSON.');
  process.exit(1);
}

if (!payload || typeof payload !== 'object' || Array.isArray(payload) || 'error' in payload || !('result' in payload)) {
  console.error('HOLD: Operator preflight returned Sanity API error or missing result.');
  process.exit(1);
}

const r = payload.result;
if (
  !r || typeof r !== 'object' || Array.isArray(r) ||
  !Array.isArray(r.baselineIds) || !r.baselineIds.every(x => typeof x === 'string') ||
  !Array.isArray(r.collisions) || !Array.isArray(r.releaseVersions) || !Array.isArray(r.activeReleases) ||
  !Number.isInteger(r.nonSystemCount) || r.nonSystemCount < 0
) {
  console.error('HOLD: Operator preflight returned unexpected result shape.');
  process.exit(1);
}

if (!r.baselineIds.includes('drafts.r05-3b-challenge-d-draft')) {
  console.error('HOLD: Draft visibility not established (drafts.r05-3b-challenge-d-draft absent); cannot grant collision CLEAR.');
  process.exit(1);
}

const missingBaseline = expectedBaselineIds.filter(id => !r.baselineIds.includes(id));
if (missingBaseline.length > 0) {
  console.error(`HOLD: Preserved #63 baseline incomplete (${missingBaseline.length} missing).`);
  process.exit(1);
}

if (r.collisions.length > 0) {
  console.error(`HOLD: Detected ${r.collisions.length} colliding record(s) for 2027-01.`);
  process.exit(1);
}

if (r.releaseVersions.length > 0 || r.activeReleases.length > 0) {
  console.error(`HOLD: Detected ${r.releaseVersions.length} release version(s) and ${r.activeReleases.length} release(s); inspect before writing.`);
  process.exit(1);
}

console.log(JSON.stringify({
  status: 'CLEAR',
  verifiedAtUtc: new Date().toISOString(),
  draftVisibilityConfirmed: true,
  preservedBaselineCount: r.baselineIds.length,
  collisionCount: 0,
  releaseVersionCount: 0,
  activeReleaseCount: 0,
  nonSystemCount: r.nonSystemCount,
}));
NODE
```

Record UTC timestamp, operator identity/role, Track A Viewer visibility result, and Track B `CLEAR`/`HOLD` disposition separately in the restricted rehearsal record.

---

## 3. Revised January 2027 Document Manifest (35 Documents + 2 Assets)

| Schema & Purpose | Published Base ID | Slug / Logical Key & Required Placement |
| --- | --- | --- |
| `monthlyPublication` · `Synthetic QA · Drifting Comet · January 2027` | `month-2027-01` | `yearMonth="2027-01"`, `year=2027`, `month=1` |
| `newsArticle` · `Synthetic QA · January rehearsal preview` | `news-preview-2027-01` | `drifting-comet-2027-01-preview` (`category="monthlyPreview"`, `publishOnDate="2026-12-28"`) |
| `challenge` · `Synthetic QA · Calendar check DD` *(31 records)* | Studio-assigned UUID v4 *(capture each base ID against its CSV row in the restricted log; verify zero `.` characters)* | Exact 31 slugs and civil dates in [drifting-comet-january-2027-roster.csv](drifting-comet-january-2027-roster.csv) |
| `scriptureCard` · `Synthetic QA · Pattern pair` | `card-drifting-comet-2027-01-thematic` | `slug="drifting-comet-2027-01-thematic"`, **`cardCategory="monthlyThematic"`**, `plannedYearMonth="2027-01"` |
| `scriptureCard` · `Synthetic QA · Full calendar` | `card-drifting-comet-2027-01-full` | `slug="drifting-comet-2027-01-full"`, **`cardCategory="monthlyFull"`**, `plannedYearMonth="2027-01"` |

- **Month (`month-2027-01`):** Created via Studio Structure (**Monthly publications → 2027 calendar months → 2027-01 → Monthly publication**), generating 31 ordered `scheduled` slots (`day-01`..`day-31`, `2027-01-01`..`2027-01-31`). Link each CSV row's published base Challenge ID once. Omit `coverImage` and `defaultSeries`.
  - **Introduction preview screen (`introduction.previewScreens[0]`):** `screenLabel="Synthetic Preview"`, `heading="January rehearsal preview"`, 1 `statementBlock` with `label="Synthetic QA"` (replacing default `"Alexis’s teaching"`) and `text="This is a synthetic calendar rehearsal."`.
  - **Welcome screen (`introduction.welcomeScreen`):** `screenLabel="Welcome"`, `heading="Welcome to the January rehearsal"`, `ctaLabel="Open January Calendar"`, 1 `statementBlock` with `label="Synthetic QA"` and `text="The January test calendar is open."`.
  - **Thematic discovery (`discoveries[0]`):** `discoverySlug="pattern-pair"`, `title="Pattern pair"`, `qualifyingChallenges` = exact two weak references to Day 01 and Day 02 published base Challenge IDs, `card` = weak reference to `card-drifting-comet-2027-01-thematic` (`cardCategory="monthlyThematic"`), `reservedCardId` unset.
  - **Full-month Card (`fullMonthCard`):** `title="Full calendar"`, `card` = weak reference to `card-drifting-comet-2027-01-full` (`cardCategory="monthlyFull"`), `reservedCardId` unset.
- **Preview News (`news-preview-2027-01`):** Created via **Advance preview News (`news-preview-2027-01`)**. `title="Synthetic QA · January rehearsal preview"`, `slug="drifting-comet-2027-01-preview"`, `category="monthlyPreview"`, `publishOnDate="2026-12-28"`, `summary="Preview the synthetic January calendar rehearsal."`, weak `relatedMonth` → `month-2027-01`. Link `month-2027-01.previewNews` weakly back to `news-preview-2027-01`. Omit `body`, `coverImage`, and `sourceSnapshot`.
- **Scripture Cards (`card-drifting-comet-2027-01-thematic` & `card-drifting-comet-2027-01-full`):** Created via **Scripture Cards → Open or create Scripture Card (`card-<slug>`)** using the slug without `card-`.
  - Thematic Card (`card-drifting-comet-2027-01-thematic`): **`cardCategory="monthlyThematic"`** (required by `monthlyPublication.ts`, `evaluateReadiness.ts`, and `monthlyProjection.ts` for discovery links).
  - Full-month Card (`card-drifting-comet-2027-01-full`): **`cardCategory="monthlyFull"`** (required by `monthlyPublication.ts`, `evaluateReadiness.ts`, and `monthlyProjection.ts` for `fullMonthCard.card`).
  - Both Cards use `plannedYearMonth="2027-01"`, `assetRevision="v1"`, **`shareEligible=false`** (explicitly toggled off from the template's `true` default), and reference-only Scripture citation metadata (`book="Psalms"`, `reference="Psalm 19:1"`, `translation="Not configured"`, `usageRightsConfirmed=false` — verified accepted by `scriptureCard.ts`, `evaluateReadiness.ts`, `monthlyProjection.ts`, and `scriptureCard.test.ts`).

### Synthetic Challenge Content Packet for Alexis's Genuine Editorial Review

Per owner direction, the existing Challenge review gate in `studio/schemaTypes/documents/challenge.ts` and `studio/schemaTypes/objects/editorialReview.ts` is **retained without circumvention**. Every one of the 31 synthetic Challenges must receive **genuine review by Alexis** before `editorialReview.adaptationReviewed` is set to `true` and the Challenge is published in `staging`.

To preserve truthful attribution so synthetic QA placeholders never appear to readers as Alexis's ministry teaching, every `statementBlock.label` must be changed from Studio's default `"Alexis’s teaching"` to **`"Synthetic QA"`** across all 31 Challenges (as well as the month's preview and Welcome screens).

| Field | Exact Proposed Value Across All 31 January 2027 Challenges |
| --- | --- |
| `title` | `Synthetic QA · Calendar check DD` (`01` through `31`) |
| `slug.current` | `drifting-comet-2027-01-day-DD` (exact rows in [drifting-comet-january-2027-roster.csv](drifting-comet-january-2027-roster.csv)) |
| `challengeType` | `reflection` |
| `primaryScripture` | `reference="Psalm 19:1"`, `translation="Not configured"` *(aligns with `scriptureReference.ts` guidance for reference-only records)*, `textStatus="referenceOnly"`, `passage` omitted, `usageRightsConfirmed=false`, `practiceStatus="notConfigured"` |
| `screens` *(1 screen, 1 block)* | `screenLabel="Synthetic Check"`, `heading="Synthetic QA · January DD"`, 1 `statementBlock` with **`label="Synthetic QA"`** and exact `text` below: |
| — Day `01` `statementBlock.text` | `Synthetic calendar check for January 01 (Pattern pair, part 1 of 2).` |
| — Day `02` `statementBlock.text` | `Synthetic calendar check for January 02 (Pattern pair, part 2 of 2).` |
| — Days `03`–`31` `statementBlock.text` | `Synthetic calendar check for January DD.` *(replace `DD` with `03`..`31`)* |
| Omitted fields | `series`, `sequence`, `releaseAt`, `summary`, `keywords`, `supersedesChallengeIds`, `companionLinks`, `importProvenance`; zero structured editorial blocks (`comparisonBlock`, `visualCardsBlock`, `connectedSequenceBlock`, `reflectionBlock`, `optionalStudyBlock`). |
| `withdrawn` | `false` |
| `editorialReview.sourceTitle` | `Synthetic QA · Drifting Comet January 2027 (Day DD)` |
| `editorialReview.adaptationReviewed` | Keep `false` in draft until **Alexis genuinely reviews** the staged Challenge; set `true` only upon her actual approval. |
| `editorialReview.reviewedBy` | Truthful reviewer identity recorded at actual review (e.g., `Alexis Waid (editorial review — synthetic staging QA)`). |
| `editorialReview.reviewedAt` | Exact real UTC ISO timestamp of Alexis's actual review (never backdated or simulated). |
| `editorialReview.reviewNotes` | `Genuine editorial review of synthetic QA placeholder content for private staging rehearsal (Drifting Comet, Issue #333). Not ministry devotional teaching.` |

> **Month, Cards & Preview News review attribution:** On `month-2027-01`, both `scriptureCard` documents, and `news-preview-2027-01`, use `monthlyEditorialReview` with truthful `reviewedBy`, real UTC `reviewedAt`, and `reviewerRole: "technical_synthetic"` (performed by Aaron / authorized technical reviewer — or `theological_editorial` if Alexis reviews those documents too).

---

## 4. Original Synthetic Card Artwork Dossier (Pending Owner Rights Approval)

Two original flat geometric PNG files have been prepared in this repository for Aaron's visual inspection and formal usage-rights approval prior to Stage A1. Neither file has been uploaded to Sanity.

| Property | Thematic Card (`Pattern pair`) | Full-Month Card (`Full calendar`) |
| --- | --- | --- |
| **Repository path** | [`docs/testing/assets/drifting-comet-2027-01-thematic-v1.png`](assets/drifting-comet-2027-01-thematic-v1.png) | [`docs/testing/assets/drifting-comet-2027-01-full-v1.png`](assets/drifting-comet-2027-01-full-v1.png) |
| **Target upload filename** | `drifting-comet-2027-01-thematic-v1.png` | `drifting-comet-2027-01-full-v1.png` |
| **Target Card document ID** | `card-drifting-comet-2027-01-thematic` | `card-drifting-comet-2027-01-full` |
| **Required `cardCategory`** | **`monthlyThematic`** | **`monthlyFull`** |
| **Format & dimensions** | PNG (RGB), `1200 × 1600` px (3:4 portrait) | PNG (RGB), `1200 × 1600` px (3:4 portrait) |
| **File size** | `65,027` bytes | `49,571` bytes |
| **SHA-256 checksum** | `69e6cce906ee61c702e560964de81d33b794dad1d6adceca2a4db92893d37707` | `d577a210bbe7473b5c663a9ff68cb98137ac45d225cf64407d7bc22eeed19ec8` |
| **`assetRevision`** | `v1` | `v1` |
| **Visual design** | Two overlapping offset circles (gold `#E5A93C` and blue `#4EA8DE`) on a dark navy field (`#14213D`) with divider line and label below. | Seven-column calendar grid with exactly 31 marked cells (`4×7 + 3`) and 4 dashed trailing cells on a dark navy field (`#14213D`) with divider line and label below. |
| **`illustrationAlt`** | `Two overlapping circles on a dark background.` | `A calendar grid with thirty-one marked cells.` |
| **`accessibleTranscription`** | `Synthetic QA · Pattern pair` | `Synthetic QA · Full calendar` |

### Provenance & Proposed Usage Rights (For Aaron's Approval)

- **Origin & provenance:** Created from scratch on `2026-11-28` ET as original geometric SVG primitives rendered locally to `1200 × 1600` RGB PNG via `rsvg-convert`, using the open-licensed system typeface `Fira Sans` (SIL Open Font License 1.1). Zero stock imagery, third-party illustrations, Bible translation quotations, or external assets were used. Both PNGs were visually inspected to verify crisp geometry, exact 31-cell count, high-contrast legibility, and exact match between visible text and `accessibleTranscription` (strictly distinct from `illustrationAlt`).
- **Proposed `rightsAndAttribution.attribution`:** `Bibleberry Engineering · Original synthetic QA graphic (Drifting Comet, Issue #333)`
- **Proposed `rightsAndAttribution.rightsStatus`:** `Original project-created synthetic QA geometric artwork for private staging rehearsal only (zero third-party or stock assets; Fira Sans SIL OFL 1.1).`
- **`rightsAndAttribution.usageRightsConfirmed`:** **MUST remain `false`/unset until Aaron explicitly accepts rights for the exact SHA-256 files above.** Only after Aaron's approval may the Stage A1 operator upload the exact checksummed files, record each Sanity asset `_ref`, and set `usageRightsConfirmed = true` (which `scriptureCard.ts` requires before Card publication).

---

## 5. Final Stage A1 Manual Studio Execution Procedure

**Entry gate:** Begin **only** after all of the following are recorded:

1. Issue `#333` is reconciled to active status under Drifting Comet.
2. Aaron approves the exact `2027-01` manifest, both checksummed PNGs + usage rights, named Studio operator(s), and exact permissible Stage A1 write/publish/correction actions.
3. Alexis's participation is scheduled for genuine review of the 31 synthetic Challenges.
4. **Track A (Section 2.2):** Staging Gateway `Viewer` token verification (`SANITY_READ_TOKEN`) has been executed and its visibility limitation (`published_only` vs `raw_drafts_visible`) recorded.
5. **Track B (Section 2.3):** An authorized **draft-visible operator** (`SANITY_OPERATOR_READ_TOKEN`) has freshly executed Command B1 immediately before Stage A1 writes and obtained **`CLEAR`** — proving live `perspective=raw` draft visibility (`drafts.r05-3b-challenge-d-draft` present), all **6** preserved `#63` fixtures intact, and **0** `2027-01` collisions/releases. Neither the dated `2026-11-29` Administrator observation nor a Track A Viewer query can satisfy this gate.

Keep a restricted operator log from the first action.

1. **Open the verified `/staging` Studio workspace.** Start local Studio (`http://localhost:3333/staging`, verified CORS-allowed) and confirm title **Bibleberry Staging**, project `80016lrq`, dataset `staging` before editing and after any restart or workspace switch. Never use bare `sanity` CLI mutation commands (`studio/sanity.cli.ts` defaults to `production`).
2. **Author all 31 Challenges in draft.** Under **Challenges**, create one Challenge per row of [drifting-comet-january-2027-roster.csv](drifting-comet-january-2027-roster.csv) using the exact values in Section 3. Immediately capture each Studio-assigned opaque base ID from the document inspector, verify it contains **zero `.` characters** (required by `validateAndProjectLibraryMonthSummary`), and pair it with its CSV row in the restricted log. Confirm `statementBlock.label` is `"Synthetic QA"` (not `"Alexis’s teaching"`). Leave `adaptationReviewed = false` in draft.
3. **Genuine editorial review & publication of the 31 Challenges.** Have **Alexis** review the 31 staged synthetic Challenge drafts in Studio. Upon her actual approval of each Challenge, record `adaptationReviewed = true`, truthful `reviewedBy`, exact real UTC `reviewedAt`, and non-ministry `reviewNotes`, confirm zero Studio form validation errors, and **Publish** each Challenge in `staging` *(required before month finalization because `monthlyPublication.ts` verifies referenced Challenges in `perspective: "published"`)*.
4. **Author, approve & publish both Scripture Cards.** Under **Scripture Cards → Open or create Scripture Card (`card-<slug>`)**, open each slug without `card-` and confirm the deterministic document ID and exact required `cardCategory`:
   - `drifting-comet-2027-01-thematic` → `_id="card-drifting-comet-2027-01-thematic"`, **`cardCategory="monthlyThematic"`**
   - `drifting-comet-2027-01-full` → `_id="card-drifting-comet-2027-01-full"`, **`cardCategory="monthlyFull"`**
   - Verify local PNG SHA-256 checksums match Section 4 before uploading. Fill `assetRevision="v1"`, exact `illustrationAlt` and `accessibleTranscription`, reference-only `scriptureCitation` (`Psalms` / `Psalm 19:1` / `Not configured` / `usageRightsConfirmed=false`), Aaron-approved `rightsAndAttribution` (`usageRightsConfirmed=true`), `plannedYearMonth="2027-01"`, and toggle **`shareEligible=false`**. Move `draft` → `inReview` → `approved` with truthful `technical_synthetic` review (real reviewer, real UTC `reviewedAt`), verify zero Studio form validation errors on every field (mitigating parity Defect D-1), and **Publish** both Cards in `staging`.
5. **Author & publish Preview News.** Open **Monthly publications → 2027 calendar months → 2027-01 → Advance preview News (`news-preview-2027-01`)**. Confirm `category="monthlyPreview"`, `publishOnDate="2026-12-28"`, and weak `relatedMonth` → `month-2027-01`. Fill `title`, **non-empty `slug`** (`drifting-comet-2027-01-preview`, mitigating parity Defect D-3), `summary`, and truthful `technical_synthetic` `editorialReview`. Confirm zero form errors and **Publish** in `staging`.
6. **Author `month-2027-01`, run scoped attribution audit, finalize & schedule.**
   - Open **Monthly publications → 2027 calendar months → 2027-01 → Monthly publication (`month-2027-01`)**.
   - Confirm 31 ordered `scheduled` slots (`2027-01-01`..`2027-01-31`), link each day's published base Challenge ID, link `previewNews` → `news-preview-2027-01`, author Introduction & Welcome screens (changing every `statementBlock.label` → `"Synthetic QA"`), configure `pattern-pair` discovery (Days 01 & 02 + `card-drifting-comet-2027-01-thematic` with `cardCategory="monthlyThematic"`) and `fullMonthCard` (`card-drifting-comet-2027-01-full` with `cardCategory="monthlyFull"`), and keep `reservedCardId` unset.
   - Run the **strictly scoped** read-only statement-attribution audit on `staging` (`perspective=raw`) restricted to the exact January 2027 rehearsal record IDs (`month-2027-01` + the 31 captured January Challenge base IDs, covering both published and `drafts.*` versions) and require **`PASS`** (`0` hits, all `32` rehearsal records present):

     ```sh
     # Export REHEARSAL_CHALLENGE_IDS as the comma-separated list of the 31 captured January 2027 base Challenge IDs
     # and SANITY_OPERATOR_READ_TOKEN as the existing authorized draft-visible read credential (never via CLI args).
     node - <<'NODE'
     const token = process.env.SANITY_OPERATOR_READ_TOKEN?.trim();
     if (!token) {
       console.error('HOLD: SANITY_OPERATOR_READ_TOKEN is unset.');
       process.exit(1);
     }

     const challengeIds = (process.env.REHEARSAL_CHALLENGE_IDS || '')
       .split(',')
       .map(s => s.trim())
       .filter(Boolean);
     const uniqueChallengeIds = [...new Set(challengeIds)];
     if (
       uniqueChallengeIds.length !== 31 ||
       uniqueChallengeIds.some(id => id.startsWith('drafts.') || id.includes('.'))
     ) {
       console.error('HOLD: REHEARSAL_CHALLENGE_IDS must contain exactly 31 distinct base Challenge IDs without drafts. prefixes or "." characters.');
       process.exit(1);
     }

     const baseIds = ['month-2027-01', ...uniqueChallengeIds];
     const rehearsalIds = [...baseIds, ...baseIds.map(id => `drafts.${id}`)];
     const endpoint = new URL('https://80016lrq.api.sanity.io/v2026-11-01/data/query/staging');
     const query = `{
       "presentIds": *[_id in $rehearsalIds]._id,
       "alexisHits": *[_id in $rehearsalIds && (
         count(screens[].blocks[defined(label) && label match "*Alexis*"]) > 0 ||
         count(introduction.previewScreens[].blocks[defined(label) && label match "*Alexis*"]) > 0 ||
         count(introduction.welcomeScreen.blocks[defined(label) && label match "*Alexis*"]) > 0
       )]{ _id, _type }
     }`;

     endpoint.searchParams.set('perspective', 'raw');
     endpoint.searchParams.set('query', query);
     endpoint.searchParams.set('$rehearsalIds', JSON.stringify(rehearsalIds));

     let res;
     try {
       res = await fetch(endpoint, {
         method: 'GET',
         headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
         signal: AbortSignal.timeout(8000),
       });
     } catch (err) {
       console.error(`HOLD: Attribution audit network/timeout error (${err?.name || 'Error'}).`);
       process.exit(1);
     }

     if (!res.ok) {
       await res.body?.cancel().catch(() => undefined);
       console.error(`HOLD: Attribution audit failed with HTTP ${res.status}.`);
       process.exit(1);
     }

     let payload;
     try {
       payload = await res.json();
     } catch {
       console.error('HOLD: Attribution audit returned invalid JSON.');
       process.exit(1);
     }

     if (!payload || typeof payload !== 'object' || Array.isArray(payload) || 'error' in payload || !('result' in payload)) {
       console.error('HOLD: Attribution audit returned Sanity API error or missing result.');
       process.exit(1);
     }

     const r = payload.result;
     if (
       !r || typeof r !== 'object' || Array.isArray(r) ||
       !Array.isArray(r.presentIds) || !r.presentIds.every(x => typeof x === 'string') ||
       !Array.isArray(r.alexisHits)
     ) {
       console.error('HOLD: Attribution audit returned unexpected result shape.');
       process.exit(1);
     }

     const presentSet = new Set(r.presentIds);
     const missingBase = baseIds.filter(id => !presentSet.has(id) && !presentSet.has(`drafts.${id}`));
     if (missingBase.length > 0) {
       console.error(`HOLD: ${missingBase.length} expected January 2027 rehearsal document(s) were absent from staging.`);
       process.exit(1);
     }

     if (r.alexisHits.length > 0) {
       console.error(`HOLD: Found ${r.alexisHits.length} January 2027 rehearsal document(s) retaining an "*Alexis*" statement label.`);
       process.exit(1);
     }

     console.log(JSON.stringify({
       status: 'PASS',
       verifiedAtUtc: new Date().toISOString(),
       scopedBaseDocumentCount: baseIds.length,
       scopedRawIdCount: rehearsalIds.length,
       alexisHitCount: 0,
     }));
     NODE
     ```

   - **Scope preservation rule:** This mandatory zero-hit gate applies **strictly** to the January 2027 rehearsal records (`month-2027-01` and the 31 January Challenges, draft and published). Record any unrelated staging-wide observations separately in the restricted operator log; **never modify any preserved `#63` (`r05-3b-*`) fixture or unrelated record to satisfy a zero-hit attribution result.**
   - Move `month-2027-01` to `inReview`, complete truthful `technical_synthetic` `editorialReview`, set `rosterFinalization` (`isFinalized=true`, `rosterVersion=1`, real `finalizedBy` and `finalizedAt`, exact 31 published base Challenge IDs, empty `priorRosters`), confirm zero Studio form validation errors (mitigating Defects D-2 & D-4), set **`editorialStatus="scheduled"`**, and **Publish** in `staging`.
7. **Inspect Published Readiness (PR #374 aligned).** Open **Editorial readiness report (`2027-01`)** (or **Inspect monthly readiness (YYYY-MM)**). Because `editorialStatus="approved"` intentionally reports `checksPass` with an informational finding while the gateway serves only `"scheduled"`, sign-off must confirm **all** of:
   - `overallStatus === "checksPass"`
   - `monthSummary.editorialStatus === "scheduled"`
   - `monthSummary.presence === "publishedSynced"`
   - `31/31` published ready Challenges, `2/2` published approved Cards (`card-drifting-comet-2027-01-thematic` with `cardCategory="monthlyThematic"` and `card-drifting-comet-2027-01-full` with `cardCategory="monthlyFull"`, `fullMonthCardStatus === "linkedAndReady"`), `finalizationSummary.matchesActiveScheduledSlots === true`, and published synced `news-preview-2027-01`.
   - Record dataset, UTC report time, status, counts, and published `_rev` values in the restricted log.
8. **Exercise a copy-only Challenge correction & reversal.** After baseline capture, edit only Day 01's `statementBlock.text` (`"Synthetic calendar check for January 01 (Pattern pair, part 1 of 2)."` → `"Synthetic calendar check updated for January 01 (Pattern pair, part 1 of 2)."`). Keep slug, date, ID, references, artwork, and `rosterVersion=1` unchanged. Have **Alexis** genuinely review the edit, update `reviewedAt`, verify zero errors, publish only Day 01, and re-verify readiness (`checksPass`). Record before/after `_rev`, actor, UTC time, and diff. For authorized reversal, restore prior wording from Studio history, re-review, publish a fresh revision, and re-verify readiness.
9. **Exercise whole-month withdrawal & recovery (after historical & earned-Card evidence, under separate explicit action authorization).** Record pre-withdrawal `month-2027-01` `_rev` and rationale, set `month-2027-01.withdrawn = true`, and publish only `month-2027-01` (keeping roster and references intact). Confirm Studio readiness reports `blocked` (withdrawn) and Alpha B staging candidate suppresses month, linked Challenges, and linked preview News (`404`, `Cache-Control: no-store`, structured Worker log `contentUnavailable`, `stage: "upstream"`, `reason: "noEligibleDocument"` per [release-gateway-diagnostics.md](../operations/release-gateway-diagnostics.md)). For authorized recovery, confirm unchanged roster/linked revisions, clear `withdrawn = false`, publish a fresh revision, and re-verify readiness (`checksPass`) and live routes. Preserve all synthetic records without automatic deletion. *(Formal `rosterVersion: 2` single-slot withdrawal remains covered offline.)*

### Alpha B Handoff Package

Hand off to Alpha B (keeping raw IDs/revisions/screenshots in the restricted record and sharing a sanitized summary): accepted Studio and candidate SHAs, approved `2027-01` manifest (confirming `cardCategory="monthlyThematic"` and `cardCategory="monthlyFull"`) and artwork rights/checksum records, exact ID-to-date/slug/asset map, before/after revisions, UTC timestamps, named operators/reviewers and approval links, readiness report evidence, **scoped** January 2027 attribution audit result (with any unrelated staging-wide observations logged separately), **Track A Viewer verification record**, and **fresh Track B draft-visible operator collision-clearance record** (confirming all 6 `#63` fixtures preserved).

---

## 6. Readiness-vs-Gateway Parity Findings (For Separate Engineering Issue Planning Assignment)

> **Scope discipline:** The four pre-existing discrepancies below were verified in source at accepted `main` `21d1bf18c4513228b41710db314d6fd2d093b7e5`. Per owner direction, **none of these are fixed under Drifting Comet**. Preserve them for separate coordination through [#369](https://github.com/Bibleberry/Bibleberry/issues/369) and Engineering Issue Planning.

### Finding D-1 — Linked `scriptureCard` metadata fetched by Studio readiness but never validated (silent `earnedCard` omission)

- **Origin:** Pre-existing.
- **Affected files & lines (`21d1bf1`):**
  - `studio/readiness/fetchReadinessData.ts` lines 111–136 (`CARDS_METADATA_QUERY`)
  - `studio/readiness/evaluateReadiness.ts` lines 249–330 (`evaluateLinkedCardMetadata`)
  - `src/gateway/monthlyProjection.ts` lines 511–549 (`sanitizeCardArtworkUrl`) and 585–755 (`validateAndProjectLinkedCard`)
  - `studio/tests/readinessGatewayParity.test.ts` lines 46–111 (tests `2098-04` legacy `reservedCardId` fixtures only; never invokes `evaluateMonthProgress` with linked `scriptureCard` docs)
- **Observed vs expected behavior:** `CARDS_METADATA_QUERY` fetches `title`, `slug`, `assetRevision`, `hasAttribution`, `hasRightsStatus`, `book`, `scriptureReference`, and `translation`, yet `evaluateLinkedCardMetadata` never checks non-empty `title`, `card-<slug>` slug alignment, `ASSET_REVISION_PATTERN`, `hasAttribution`, `hasRightsStatus`, `book`, `scriptureReference`, or non-empty `translation` (nor CDN URL project/dataset binding). Meanwhile `validateAndProjectLinkedCard` silently fails closed (`earnedCard: undefined`, HTTP `200`, no gateway diagnostic log) if any of those fields fail. Studio readiness can therefore report `overallStatus: "checksPass"` and `fullMonthCardStatus: "linkedAndReady"` while readers who complete the month receive no earned Card artifact.
- **Minimal reproduction:** Construct a scheduled month with a published, `approved` linked `scriptureCard` (`_id: "card-test-card"`) that sets `rightsAndAttribution.attribution = ""` (or `assetRevision = ""` or `scriptureCitation.book = ""` or mismatched `slug.current`). Run `evaluateMonthlyReadiness(...)` → reports `checksPass` and `linkedAndReady`. Run `evaluateMonthProgress(...)` with all qualifying Challenge IDs → returns `ok: true` with `isEarned: true` but `earnedCard: undefined`.
- **Stage A1 mitigation:** Enforce zero Studio form validation errors (`scriptureCard.ts` validates all eight fields at editor time) before publishing both Cards, and explicitly verify `earnedCard` payload presence during Alpha B.

### Finding D-2 — `evaluateReadiness.ts` omits `discoverySlug` token-pattern validation and intra-discovery duplicate `qualifyingChallengeRefs` check

- **Origin:** Pre-existing.
- **Affected files & lines (`21d1bf1`):**
  - `studio/readiness/evaluateReadiness.ts` lines 1485–1587
  - `src/gateway/monthlyProjection.ts` lines 797–802 (`SLUG_TOKEN_PATTERN`) and 818–831 (`seenRefs`)
- **Observed vs expected behavior:** `evaluateReadiness.ts` checks that `discoverySlug` is non-empty and unique within the month, but does not enforce `SLUG_TOKEN_PATTERN` (`^[a-z0-9]+(?:-[a-z0-9]+)*$`), and does not reject duplicate `qualifyingChallengeRefs` within a single discovery. `validateDiscoveriesAndFullMonth` rejects invalid `discoverySlug` with `malformedDocument` (`404`) and duplicate qualifying refs with `invalidCalendarAssignment` (`404`), withholding the entire active month.
- **Minimal reproduction:** In `studio/tests/readinessGatewayParity.test.ts`, add a variant on `month-2098-04` that sets `discoveries[0].discoverySlug = "Invalid Slug"` OR duplicates `discoveries[0].qualifyingChallenges[0]` inside `discoveries[0].qualifyingChallenges`. `inspectMonthlyReadiness` returns `checksPass`; `validateAndProjectMonthDetail` fails closed with `malformedDocument` / `invalidCalendarAssignment` (`404`), violating the parity SAFETY rule.
- **Stage A1 mitigation:** Manual Studio form validation (`studio/schemaTypes/objects/monthlyDiscovery.ts` lines 16–20 and 40) enforces both rules during editing; confirm `discoverySlug = "pattern-pair"` and two distinct Day 01/02 references with zero form errors.

### Finding D-3 — `evaluateReadiness.ts` fetches but never validates `previewNews.slug`

- **Origin:** Pre-existing.
- **Affected files & lines (`21d1bf1`):**
  - `studio/readiness/fetchReadinessData.ts` line 143 (`PREVIEW_NEWS_METADATA_QUERY`)
  - `studio/readiness/evaluateReadiness.ts` lines 1766–1774
  - `src/gateway/monthlyProjection.ts` lines 1285–1290 (`validateAndProjectNewsArticle`)
  - `studio/tests/readinessGatewayParity.test.ts` (does not invoke `validateAndProjectNewsArticle`)
- **Observed vs expected behavior:** `PREVIEW_NEWS_METADATA_QUERY` projects `"slug": slug.current`, but `evaluateReadiness.ts` checks only `title` and `hasSummary`. If `news-preview-YYYY-MM` has an empty `slug.current`, Studio readiness reports `checksPass` while `GET /api/news` silently drops the article (`itemsRejected` / `malformedDocument`).
- **Minimal reproduction:** Clear `slug.current = ""` on `news-preview-2098-04` in the R08A fixture set. `inspectMonthlyReadiness` returns `checksPass`; `validateAndProjectNewsArticle` returns `{ ok: false, reason: "malformedDocument" }`.
- **Stage A1 mitigation:** Explicitly enter and verify `slug = "drifting-comet-2027-01-preview"` with zero Studio form errors on `news-preview-2027-01`.

### Finding D-4 — Metadata-only readiness boundary vs `/api/challenges/:slug` block validation & `/api/library/months` dot-ID rejection

- **Origin:** Pre-existing architectural boundary (documented in part by `SCHEMA_VALIDATION_DISCLAIMER`).
- **Affected files & lines (`21d1bf1`):**
  - `studio/readiness/fetchReadinessData.ts` lines 35–40 and 89–109
  - `src/gateway/projection.ts` lines 495–530 (`validateScreenBlocks`) and 604
  - `src/gateway/monthlyProjection.ts` lines 120–137 (`sanitizeIntroScreen`) and 1389–1448 (`hasNamespaceDelimiter` in `validateAndProjectLibraryMonthSummary`)
- **Observed vs expected behavior:** Studio readiness inspects screen/block counts and `unapprovedBlockCount` rather than individual screen block shapes or nested `scriptureBlock` rights (so a Challenge screen with `blocks: []` or an unlicensed `scriptureBlock` inside an intro/Challenge screen can pass readiness while failing `/api/challenges/:slug` or `/api/months/:yearMonth`). Separately, `validateAndProjectLibraryMonthSummary` rejects any Challenge `_id` containing a `.` character (`hasNamespaceDelimiter`) as `draftDocument` when building `GET /api/library/months`, whereas Studio readiness rejects only leading `drafts.` prefixes.
- **Minimal reproduction:** (a) Create a Challenge with `screens: [{ _key: "s1", _type: "challengeScreen", blocks: [] }]` (`screenCount === 1`, `unapprovedBlockCount === 0`): readiness reports `checksPass`, while `validateAndProjectChallenge` fails closed (`unapprovedBlocks`). (b) Assign a published Challenge with `_id: "custom.id.day1"` (no `drafts.` prefix): readiness and `validateAndProjectMonthDetail` accept it, while `validateAndProjectLibraryMonthSummary` rejects the month (`draftDocument`).
- **Stage A1 mitigation:** Require zero Studio form errors on all 35 documents, keep Challenge screens to a single valid `statementBlock`, and confirm every Studio-assigned Challenge UUID v4 contains zero `.` characters.

---

## 7. Reproduced Offline Verification Evidence (`21d1bf18c4513228b41710db314d6fd2d093b7e5`)

Run from repository root after integrating accepted `origin/main` (`21d1bf18c4513228b41710db314d6fd2d093b7e5`):

```sh
node --experimental-strip-types scripts/r08a-monthly-fixtures.ts
CI=1 npm --prefix studio run test:schema
CI=1 npm --prefix studio run typecheck
npm run test:gateway
```

- **R08A-4A offline fixture validation:** **110/110 checks PASS** across 127 deterministic documents (28-, 29-leap, 30-, and 31-day months); manifest SHA-256 `3622899c2eae45ada31d0de81a43113b128afff6fafee452e6823a16683e76a8`. (`--preflight` returns `NOT_RUN` locally because `SANITY_READ_TOKEN` is unset.)
- **Studio schema, readiness & parity suite (`test:schema`):** **63/63 PASS** (`importProvenance` 13, `monthlyPublication` 16, `r08aMonthlyFixtures` 4, `scriptureCard` 9, `monthlyReadiness` 8, `resources` 8, `readinessGatewayParity` 5 across 29 editorial variants).
- **Studio typecheck (`tsc --noEmit`):** **PASS**.
- **Release Gateway suite (`npm run test:gateway`):** **133/133 PASS** (diagnostics, upstream timeout, dual-path release, linked Cards, Library months, staging verification, Worker routing).
- **January 2027 CSV, Card categories & calendar helper check:** All 31 rows of [drifting-comet-january-2027-roster.csv](drifting-comet-january-2027-roster.csv) verified row-by-row against `buildMonthlySlots(2027, 1)` (Studio & Gateway `daysInMonth(2027, 1) === 31`) and `computeAdvancePreviewStartDate(2027, 1) === "2026-12-28"`; both `cardCategory` values (`monthlyThematic`, `monthlyFull`) verified against `ALLOWED_CARD_CATEGORIES`.
- **Runbook command security & fail-closed verification (synthetic tokens + mocked Sanity responses):** Extracted and executed verbatim Commands A2, B1, and Step 6 attribution audit under `bash -x` with synthetic credentials and mocked HTTP responses, confirming: zero token presence in process `argv` or shell trace output; Viewer published-only visibility (`draftFixtureCount=0`) never grants collision clearance (`collisionClearanceGranted: false`); Operator B1 fails closed (`HOLD`, exit `1`) on missing token, HTTP 401/500, invalid JSON, Sanity `{ error }` payload, unexpected result shape, absent `drafts.r05-3b-challenge-d-draft` (published-only credential), missing `#63` fixture, or non-zero collision/release, and emits `CLEAR` (exit `0`) only when draft visibility, all 6 preserved fixtures, and 0 collisions/releases all pass; Step 6 attribution audit restricts queries strictly to `$rehearsalIds` (64 IDs), fails closed on missing docs or `*Alexis*` hits, and ignores unrelated staging records.

---

## 8. Owner Authorization Checklist Before Stage A1 Execution

- [ ] **Issue reconciliation (Dev Management & Planning):** Reopen/reconcile [#333](https://github.com/Bibleberry/Bibleberry/issues/333) and restore active Project v2 status under Drifting Comet.
- [ ] **Artwork rights sign-off (Aaron):** Inspect both PNGs in Section 4, confirm SHA-256 checksums, and record explicit usage-rights approval before `rightsAndAttribution.usageRightsConfirmed = true` may be set.
- [ ] **Track A — Staging Gateway Viewer verification (Authorized Operator):** Run Section 2.2 (`SANITY_READ_TOKEN`) to confirm gateway read capability and document Viewer visibility limitations (never treated as collision clearance).
- [ ] **Track B — Fresh draft-visible operator collision & preservation clearance (Authorized Draft-Visible Operator):** Run Section 2.3 (`SANITY_OPERATOR_READ_TOKEN`) immediately before Stage A1 writes and record `CLEAR` proving live draft visibility (`drafts.r05-3b-challenge-d-draft`), all 6 `#63` fixtures intact, and 0 `2027-01` collisions/releases; any failure is `HOLD`.
- [ ] **Alexis Challenge review coordination (Aaron & Alexis):** Confirm Alexis's genuine editorial review of the 31 synthetic Challenges in `staging` before publishing Challenges or finalizing `month-2027-01`.
- [ ] **Explicit Stage A1 write authorization (Aaron):** Authorize named operator/reviewer, exact `80016lrq / staging` scope, and permissible draft, upload, publish, copy-only correction/reversal, and (separately) post-historical whole-month withdrawal/recovery actions.
- [ ] **Separate Planning routing (Dev & Planning):** Route parity findings D-1 through D-4 through [#369](https://github.com/Bibleberry/Bibleberry/issues/369) and Engineering Issue Planning as a separate bounded assignment.
