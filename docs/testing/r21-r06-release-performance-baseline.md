# Willow Circuit (Issue #37 / R21) — Guest-Only R06 Release Performance Baseline

**Assignment:** Willow Circuit ([Issue #37](https://github.com/Bibleberry/Bibleberry/issues/37), R21 initial profiling & benchmark-tooling phase)  
**Date:** November 28–29, 2026  
**Baseline Tooling Commit (clean working tree):** `5493e983a6b748eb152fb6142326775e1a6c2e23` on `test/issue-37-willow-circuit`  
**Verified `main` Application Source:** `ebb08449323a5a4e679b069729d075851c998ae6`  
**Machine-Readable Baseline Artifact:** [r21-r06-release-baseline.json](r21-r06-release-baseline.json) (`schemaVersion: "r21-r06-release-v1"`)  
**Benchmark Entrypoint:** `scripts/performance-baseline.ts --scenario r06-release`

> **Evidence boundary — read first:** Every timing, frame-pacing, and memory number in this report comes from **headless desktop Chromium mobile-viewport emulation** (`390×844` CSS px, touch, DPR 1) running against a **local loopback HTTP server with synthetic gateway fixtures** and **CDP-blocked external Google Fonts**. It establishes a deterministic, repeatable engineering baseline for the **actual guest-only R06 release artifact**, but **does NOT certify physical inexpensive/older Android hardware, Android System WebView, Capacitor APK packaging, ~2 GB RAM OS eviction, live Cloudflare/Sanity latency, or production font/media delivery**. Physical-device qualification and final performance-budget approval remain **UNVERIFIED / PENDING OWNER ACCEPTANCE**.

---

## 1. Executive Summary

Profiling the **actual guest-only R06 release artifact** (verified byte-for-byte identical across all 11 `dist/` files to `scripts/release/r06-preflight.mjs` at `ebb08449323a5a4e679b069729d075851c998ae6`) reveals a sharp, actionable split between **cold-start delivery** and **in-session reading performance**:

1. **Cold-start delivery is the primary bottleneck on budget Android and constrained networks (Measured — Emulation):**
   - Cold Today → usable `"Open Today’s Reading"` CTA takes **897.9 ms** unthrottled, **2,737.8 ms** on Constrained 3G (4× CPU, 150 ms RTT, 1,638 kbps down), and **6,968.6 ms (~7.0 s)** on Budget Android Slow 3G (6× CPU, 300 ms RTT, 410 kbps down), with **4 cold-start long tasks (418 ms total)** and **LCP at 6,916 ms**.
   - Every cold start downloads **229,700 B of gzipped JS** (**797,537 B uncompressed**) and **25,572 B of gzipped CSS** (**154,852 B uncompressed**) across a **sequential two-stage waterfall**: `index.html` → `assets/index-*.js` (77.7 kB gz) → runtime `React.lazy()` import of monolithic `assets/R06ReaderShell-*.js` (**556.9 kB raw / 151.4 kB gz**, exceeding Vite's 500 kB chunk warning) + `assets/R06ReaderShell-*.css` (145.2 kB raw / 22.1 kB gz) → **3 eager gateway API calls** (including a **duplicate `GET /api/months/2026-11`** and an eager `GET /api/challenges` catalog call).
2. **Repeat loads with browser HTTP caching are dramatically faster, yet still show parse/boot overhead (Measured — Emulation):**
   - With immutable caching on hashed `/assets/*`, repeat Today loads transfer **0 B of JS and 0 B of CSS**, cutting Budget Android Slow 3G load time from **6,968.6 ms → 1,392.8 ms** (a 5.0× reduction). However, parsing/evaluating ~798 kB of uncompressed JS plus fetching live `no-store` gateway endpoints still costs ~1.1–1.4 s on throttled profiles.
3. **Long-form reading across all nine instructional blocks (CB1–CB9) is smooth and NOT the bottleneck (Measured — Emulation):**
   - Rendering a full 3-screen synthetic teaching exercising **all 9 supported instructional block types** (`scriptureBlock`, `richTextBlock`, `statementBlock`, `comparisonBlock`, `visualCardsBlock`, `connectedSequenceBlock`, `reflectionBlock`, `optionalStudyBlock`, `prayerBlock`) plus `companionLinks` spanning **16,624 CSS px** (`39` paragraphs, `607` live DOM nodes) scrolled through `.r06-viewport` at **16.7 ms p95 frame time**, **0 dropped frames > 33.3 ms**, and **0 scroll long tasks** even under 6× CPU throttling.
   - Interactive controls inside the Challenge (Reflection choice: **64.4 ms**; Optional deeper study expand: **62.9 ms**; Screen 1 → Screen 2 advance: **101.3 ms**) and reading-position persistence/reload resume (`screenId: "deepening"`) functioned reliably with **0 console errors, 0 uncaught exceptions, and 0 unexpected external requests**.
   - **Product principle validated:** Bibleberry does **not** need to shorten Alexis's teaching or remove instructional blocks to serve budget Android phones; the high-leverage gains are strictly in **packaging, code splitting, startup waterfall removal, CSS/font delivery, and eliminating redundant Today API calls**.
4. **Investigation of the two previously observed build warnings (Measured — Static & Bundle Audit):**
   - **Large JS chunk (> 500 kB):** **CONFIRMED PRESENT & MATERIAL** in the guest-only R06 release artifact (`assets/R06ReaderShell-ClSYApUz.js` = **556,937 B raw / 151,400 B gzip / 123,152 B brotli**).
   - **Mixed static/dynamic guest Shelf dependencies:** **NOT PRESENT** in the guest-only R06 release artifact (`0` mixed-import Rollup warnings). That warning originates solely from legacy `src/App.tsx:1387`, which `scripts/release/r06-client-build.mjs` replaces with a disabled stub. However, **8 Shelf UI modules (`src/components/shelf/*`, 44,341 rendered bytes)** are still eagerly bundled into `R06ReaderShell-*.js` due to static imports in `ReaderScreens.tsx`.

---

## 2. Exact Candidate, Build Configuration & Reproducibility

### 2.1 Candidate & Byte-for-Byte Preflight Parity

- **Application source (`src/`, `public/`, `vite.config.ts`, `package-lock.json`):** Identical to verified `main` commit `ebb08449323a5a4e679b069729d075851c998ae6`.
- **Benchmark execution commit:** `5493e983a6b748eb152fb6142326775e1a6c2e23` (`test/issue-37-willow-circuit`, clean working tree, `gitDirty: false`).
- **Build profile:** `production-r06-release` (`channel: "r06-staging-guest"`), reusing `flags`, `assertReaderModules`, and `assertReaderFiles` from `scripts/release/r06-staging-profile.mjs` and the exact `r06-staging-reader-boundary` plugin (`src/App.tsx` and `src/cms/reader/catalogProvider.ts` replaced with disabled stubs; `vite-plugin-inspect-dom-simple` removed; `base: '/'`; `publicDir: false`; `sourcemap: false`; `public/favicon.svg` and `public/_headers` copied):
  - `VITE_ENABLE_R06_SHELL=true`
  - `VITE_ENABLE_RELEASE_GATEWAY_SOURCE=true`
  - `VITE_RELEASE_GATEWAY_ORIGIN=""`
  - `VITE_GATEWAY_ORIGIN=""`
  - `VITE_ENABLE_DEVELOPER_STUDIO=false`
  - `VITE_ENABLE_CHALLENGE_PILOT=false`
  - `VITE_ENABLE_PARTICIPATION_PILOT=false`
  - `VITE_ENABLE_NATIVE_LIFECYCLE_PROBE=false`
- **Byte-for-byte release-artifact verification:** Independently ran `node scripts/release/r06-preflight.mjs build ebb08449323a5a4e679b069729d075851c998ae6 <out> "$HOME/.npm"`, producing:
  - `manifestSha256`: `bb66036f4ec380ecebcdb1caba0b36f953e22206f097c673b0e4ced956b84540`
  - `artifactSha256`: `3ac2dd44c3569be775f4a80b7c848cfb86cbfa33080b0094c519790706f21b00`
  - **All 11 `dist/*` files matched SHA-256 byte-for-byte** between `r06-preflight.mjs` and `scripts/performance/r06-release-build.ts`.

### 2.2 Host, Toolchain & Reproduction Commands

- **Host:** Linux `7.2.15-arch1-1` (`x64`), Intel(R) Core(TM) i5-6500 @ 3.20 GHz (4 logical CPUs), 31,986 MiB RAM.
- **Runtime & toolchain:** Node `v24.22.3`, npm `12.2.2`, TypeScript `5.9.3`, Vite `7.3.7`, Wrangler `4.158.0`, Playwright `1.64.1`, headless Chromium `156.0.8078.4`.

```sh
# 1. Install locked dependencies and Chromium
npm ci
npx playwright install chromium

# 2. Run reproducible guest-only R06 release baseline (3 samples × 3 profiles)
PERF_RUNS=3 npm run perf:baseline -- --scenario r06-release --quiet \
  --json-out /tmp/r21-r06-release.json \
  --md-out /tmp/r21-r06-release.md

# 3. Run unit, schema, server, and network-interruption performance tests
npm run test:performance
```

### 2.3 Measurement Methodology & Emulation Profiles

- **Loopback HTTP server (`scripts/performance/r06-release-server.ts`):** Serves the built R06 `dist/` with real `gzip` compression, Cloudflare-matching `Cache-Control: public, max-age=31536000, immutable` on `/assets/*`, `Cache-Control: no-cache` on `/` and `/index.html`, `dist/_headers` security headers on static assets (`/_headers` returns 404), and synthetic `/api/*` gateway endpoints with `Cache-Control: no-store`.
- **Why no Playwright `page.route()`:** Calling `page.route()` / `context.route()` disables Chromium's HTTP cache for the entire context. Instead, this harness serves `/api/*` directly from the local loopback server and blocks external hosts (`fonts.googleapis.com`, `fonts.gstatic.com`, `*.sanity.io`, `*.supabase.co`) via CDP `Network.setBlockedURLs`, preserving **true browser HTTP caching** on repeat loads and **real CDP network throttling** across both static assets and API JSON responses.
- **Deterministic clock & fixtures:** Browser `Date` is frozen at `2026-11-19T17:00:00Z` (`America/New_York`) while `performance.now()`, `PerformanceObserver`, `requestAnimationFrame`, and timers run natively. Guest storage seeds an already-onboarded guest (`introStatus: "completed"`, `tutorialStatus: "completed"`, `textScale: "default"`, active focus month `2026-11`).
- **Viewport:** `390×844` CSS px, `isMobile: true`, `hasTouch: true`, `deviceScaleFactor: 1`, `serviceWorkers: 'block'`.
- **Three documented emulation profiles:**
  1. **`unthrottled`**: 1× CPU, no explicit network shaping (fast desktop reference).
  2. **`constrained-3g`**: CDP 4× CPU slowdown, 150 ms RTT, 200 KiB/s (~1,638 kbps) down, 96 KiB/s (~786 kbps) up (matches R21-1 / Birch Falcon for continuity).
  3. **`budget-android-slow-3g`**: CDP 6× CPU slowdown, 300 ms RTT, 50 KiB/s (~410 kbps) down, 50 KiB/s (~410 kbps) up (approximates an inexpensive/older Android CPU on poor 3G mobile connectivity).
- **Memory & scroll instrumentation:** Uses CDP `Performance.getMetrics` for exact unbucketed Chromium V8 `JSHeapUsedSize`, `JSHeapTotalSize`, `Nodes`, `JSEventListeners`, `LayoutCount`, `RecalcStyleCount`, `ScriptDuration`, and `TaskDuration` (overcoming the bucketed `10,000,000 B` ceiling observed with `performance.memory` in R21-1). Scrolls `.r06-viewport` (R06's actual scroll container) while sampling `requestAnimationFrame` frame-to-frame deltas and `longtask` entries.

---

## 3. Production Asset Footprint & Mandatory Investigations

### 3.1 Exact `dist/` Inventory (Compressed & Uncompressed)

| File | Role | Raw bytes | Gzip bytes | Brotli bytes | SHA-256 (prefix) |
| --- | --- | ---: | ---: | ---: | --- |
| `assets/R06ReaderShell-ClSYApUz.js` | Lazy-loaded immediately on boot (monolithic shell) | 556,937 | 151,400 | 123,152 | `06fb7740…` |
| `assets/index-76gPYUVQ.js` | HTML `<script type="module">` initial entry | 240,600 | 77,700 | 67,357 | `ec990517…` |
| `assets/R06ReaderShell-DLfa2Gqm.css` | CSS attached to `R06ReaderShell` chunk | 145,173 | 22,092 | 18,372 | `5e117488…` |
| `assets/index-D03tQBLB.css` | HTML `<link rel="stylesheet">` initial entry | 9,679 | 2,880 | 2,468 | `1600c54d…` |
| `assets/web-DyiuWQuN.js` | `@capacitor/preferences` web shim (unused in web startup) | 1,245 | 586 | 496 | `cc6a9f3e…` |
| `assets/web-DFdFDNyG.js` | `@capacitor/app` web shim (unused in web startup) | 842 | 401 | 304 | `327bd6e3…` |
| `index.html` | SPA root document | 671 | 407 | 246 | `025e6d12…` |
| `_headers` | Cloudflare static security headers (not browser-served) | 542 | 357 | 279 | `e1369d69…` |
| `favicon.svg` | Site icon | 387 | 275 | 245 | `258b679b…` |
| `assets/index-nqHVoaJ2.js` | `@capacitor/preferences` loader stub | 356 | 243 | 227 | `3dd81b89…` |
| `assets/index-YAder5nK.js` | `@capacitor/app` loader stub | 332 | 238 | 219 | `312095f9…` |
| **HTML-linked initial entry (JS + CSS)** | `index-*.js` + `index-*.css` | **250,279** | **80,580** | **69,825** | — |
| **Actual eager cold-start JS + CSS fetched on Today** | `index-*` + `R06ReaderShell-*` (4 files) | **952,389** | **254,072** | **211,349** | — |
| **Total `dist/` (11 files)** | All emitted release files | **956,764** | **256,579** | **213,365** | — |

### 3.2 Investigation A — Large JavaScript Chunk (`R06ReaderShell-ClSYApUz.js`)

**Verdict: Confirmed real, measurable startup problem in the guest-only R06 release artifact.**

- `assets/R06ReaderShell-ClSYApUz.js` is **556,937 B raw (151,400 B gzip / 123,152 B brotli)** — exceeding Vite's 500 kB warning threshold — and is downloaded **unconditionally on cold start** right after `assets/index-76gPYUVQ.js` (240,600 B raw / 77,700 B gzip).
- **Measured wire impact on cold start:**
  - Constrained 3G: `index-*.js` takes **562.8 ms**, followed sequentially by `R06ReaderShell-*.js` (**1,010.1 ms**) + `R06ReaderShell-*.css` (**378.8 ms**).
  - Budget Android Slow 3G: `index-*.js` takes **1,928.8 ms**, followed sequentially by `R06ReaderShell-*.js` (**3,743.8 ms**) + `R06ReaderShell-*.css` (**1,222.6 ms**). Together these two sequential JS/CSS transfers account for **~5.7 s of the 7.0 s cold start**.
- **Top rendered module-group contributors inside `R06ReaderShell-ClSYApUz.js`** (pre-minification rendered bytes from Rollup `generateBundle`):
  - `node_modules/zod`: **260,589 B** (classic Zod v4 pulled eagerly by `monthProvider.ts`, `navigationModel.ts`, `navigationBrowser.ts`, `mapChallenge.ts`, `libraryMonthIndexProvider.ts`, `newsProvider.ts`, `releasedCatalogProvider.ts`; also emits 2 Rollup `@__PURE__` annotation warnings and 1 circular dependency warning).
  - `src/cms/reader`: **104,078 B** (includes `monthProvider.ts`, `libraryMonthIndexProvider.ts`, `newsProvider.ts`, `releasedCatalogProvider.ts`, `ReleasedChallengeHost.tsx` — several only needed on Library, News, or Challenge screens).
  - `src/components/month`: **72,521 B** (not rendered on Today landing).
  - `src/readerShell/today`: **62,193 B** (needed on Today).
  - `src/readerShell/chrome`: **49,897 B** (`ReaderScreens.tsx` statically imports every screen in the app, plus `MoreLanding`, `AccountProgressScreen`, `MoreIntroductionReplay`).
  - `src/components/shelf`: **44,341 B** (Library/Shelf UI dialogs & cards — not rendered on Today).
  - `src/components/savedScripture`: **44,184 B** (Collections tab — not rendered on Today).
  - `src/components/notebook`: **37,363 B** (Collections tab — not rendered on Today).
  - `src/components/challenge`: **35,187 B** (Challenge player + `@portabletext/react` — not rendered on Today).
  - `src/components/library` + `src/components/libraryShelf`: **53,990 B** combined (Library tab — not rendered on Today).
  - `src/components/announcements`: **25,344 B**.
  - `src/components/news`: **23,711 B** (More/News — not rendered on Today).
  - `src/readerShell/appearance`: **20,940 B** (More/Appearance — not rendered on Today).
  - `src/readerShell/navigation`: **20,685 B**.
- **Secondary contributor inside `index-76gPYUVQ.js`:**
  - `node_modules/react-dom`: **561,127 B** rendered.
  - **`node_modules/react-router`: 81,109 B rendered** — imported **only** at `src/main.tsx:3` (`<BrowserRouter>`). Static `grep` confirms **zero** files inside `src/readerShell/` or any R06 component import hooks or components from `react-router`; R06 implements its own hash/history navigation in `src/readerShell/chrome/useReaderNavigation.ts`.
  - `node_modules/@capacitor/core`: **23,745 B** rendered.

### 3.3 Investigation B — Mixed Static/Dynamic Guest Shelf Dependencies

**Verdict: Not present in the guest-only R06 release artifact; distinct from the legacy build warning, though Shelf UI modules are still unnecessarily eager.**

- **Why the warning appeared previously:** In the standard dual-mode/legacy build (`npm run build`), `src/App.tsx:1387` performs `await import('./shelfPersistence/defaultGuestShelfStore')`, while five modules (`AppHubContinueHost.tsx`, `AppLibraryShelfHost.tsx`, `MonthShelfAction.tsx`, `AccountProgressScreen.tsx`, and `TodayHost.tsx`) statically import `src/shelfPersistence/defaultGuestShelfStore.ts`. Vite/Rollup therefore emits:
  > `src/shelfPersistence/defaultGuestShelfStore.ts is dynamically imported by src/App.tsx but also statically imported by ..., dynamic import will not move module into another chunk.`
- **What actually happens in the guest-only R06 release artifact:** `scripts/release/r06-client-build.mjs` replaces `src/App.tsx` with `DisabledLegacyReader` via `r06-staging-reader-boundary`. Consequently, **no dynamic import of `defaultGuestShelfStore.ts` exists in the R06 release module graph**, and Rollup emits **zero** mixed static/dynamic warnings (`hasMixedStaticDynamicWarning: false`).
- **Remaining practical impact in R06:** All **16** Shelf-related modules (**101,408 rendered bytes**) live inside `assets/R06ReaderShell-ClSYApUz.js`:
  - **Persistence & policy (`src/shelfPersistence/*` + `src/shelf/*` — 8 modules, 57,067 rendered bytes):** Legitimately required by `TodayHost` for Shelf rollover and prior-month continuation.
  - **Shelf UI views & dialogs (`src/components/shelf/*` — 8 modules, 44,341 rendered bytes):** Only needed when the reader opens the **Library / Shelf** tab, yet bundled eagerly on Today because `ReaderScreens.tsx` statically imports `AppLibraryShelfHost`. Lazy-loading `AppLibraryShelfHost` (alongside other non-Today tabs) cleanly removes these 44.3 kB of Shelf UI from Today's initial parse/download path.

---

## 4. Measured Baseline & Repeatability Evidence

### 4.1 Primary Baseline (Batch 1 — `5493e983`, clean, 3 samples per profile)

Values show **median (min–max)**. Recorded in [r21-r06-release-baseline.json](r21-r06-release-baseline.json).

| Observation | Unthrottled (1× CPU) | Constrained 3G (4× CPU, 150 ms, 1,638/786 kbps) | Budget Android Slow 3G (6× CPU, 300 ms, 410/410 kbps) |
| --- | ---: | ---: | ---: |
| **Cold Today → usable CTA (ms)** | 897.9 (896.6–923.1) | 2,737.8 (2,736.4–2,745.7) | **6,968.6 (6,966.1–6,972.9)** |
| Cold Today FCP (ms) | 64.0 (64.0–72.0) | 924.0 (920.0–932.0) | 2,548.0 (2,548.0–2,552.0) |
| Cold Today LCP (ms) | 436.0 (424.0–452.0) | 2,308.0 (2,296.0–2,308.0) | 6,916.0 (6,912.0–6,920.0) |
| Cold Today CLS | 0.0000 | 0.0701 | 0.0701 |
| Cold Today long tasks (count / total ms) | 0 / 0.0 | 2 / 204.0 (199–208) | 4 / 418.0 (417–424) |
| Cold Today CDP ScriptDuration (ms) | 97.1 (96.5–97.9) | 346.7 (336.1–352.8) | 516.5 (511.6–522.6) |
| Cold Today JS / CSS / API wire transfer (B) | 229,700 / 25,572 / 3,492 | 229,700 / 25,572 / 3,492 | 229,700 / 25,572 / 3,492 |
| **Repeat Today (warm cache) → usable CTA (ms)** | 866.0 (370.8–869.2) | 1,129.8 (1,129.3–1,139.0) | 1,392.8 (1,392.5–1,399.1) |
| Repeat Today FCP (ms) | 64.0 (40.0–64.0) | 280.0 (280.0–284.0) | 500.0 (500.0–512.0) |
| Repeat Today JS / CSS wire transfer (B) | **0 / 0** (cache hit) | **0 / 0** (cache hit) | **0 / 0** (cache hit) |
| Today → Challenge offline drop (`ERR_INTERNET_DISCONNECTED`) error (ms) | 62.1 (58.1–65.4) | 88.8 (86.4–89.6) | 119.2 (115.1–143.5) |
| Challenge Retry → CB1–CB9 Opening visible (ms) | 107.4 (106.8–121.5) | 381.5 (380.9–385.5) | 877.5 (875.1–880.9) |
| Reflection choice interaction (ms) | 50.9 (44.7–52.3) | 71.5 (35.7–72.5) | 64.4 (61.5–72.0) |
| Optional deeper study expand (ms) | 52.2 (32.8–53.5) | 49.4 (48.8–54.6) | 62.9 (54.4–82.7) |
| Long-form scroll (15,780 px / 16,624 px height) duration (ms) | 1,357.6 (1,353.1–1,360.6) | 1,333.7 (1,325.8–1,334.2) | 1,355.2 (1,354.2–1,367.1) |
| Scroll p95 frame time / dropped frames > 33.3 ms / long tasks | 16.7 ms / 0 / 0 | 16.7 ms / 0 / 0 | 16.7 ms / 0 / 0 |
| Advance Screen 1 → Screen 2 (ms) | 50.0 (48.4–63.0) | 69.1 (65.1–87.0) | 101.3 (100.8–101.8) |
| Exit Challenge → Today Resume CTA (ms) | 61.0 (60.2–62.6) | 253.8 (247.5–264.4) | 896.2 (894.2–900.7) |
| Reload Today with in-progress state (ms) | 844.3 (843.4–846.4) | 1,088.6 (1,082.1–1,093.1) | 1,348.5 (1,341.5–1,369.7) |
| Today Resume CTA → persisted Screen 2 (ms) | 67.6 (61.7–74.4) | 351.4 (258.9–357.0) | 878.6 (876.8–879.4) |
| Today → 30-day November Month Screen (with intro) (ms) | 406.6 (405.5–414.8) | 690.8 (657.8–694.2) | 1,342.6 (1,339.4–1,354.8) |
| Today HTTP 503 failure alert (ms) | 898.3 (894.8–898.9) | 1,327.4 (1,327.2–1,342.2) | 1,736.2 (1,715.7–1,751.0) |
| Today Retry recovery (ms) | 58.1 (47.5–58.8) | 248.7 (243.0–267.0) | 893.6 (871.6–917.9) |
| **V8 JS heap used — Cold Today (MB)** *(engine heap only)* | 5.71 (5.70–5.74) | 5.84 (5.83–5.84) | 5.82 (5.81–5.84) |
| **V8 JS heap used — CB1–CB9 Challenge (MB)** | 10.19 (10.19–11.71) | 9.55 (9.53–11.74) | 11.78 (9.58–11.79) |
| **V8 JS heap used — 30-day Month Screen (MB)** | 15.96 (15.94–18.24) | 18.02 (18.02–18.07) | 13.76 (13.75–13.77) |
| **Live DOM nodes — Today / Challenge / Month Screen** | 114 / 607 / 1,938 | 114 / 607 / 1,938 | 114 / 607 / 1,938 |

### 4.2 Multi-Batch Repeatability Evidence (Batch 1 vs Independent Batch 2)

An independent second 3-sample × 3-profile batch (fresh build, fresh server, fresh Chromium) was executed back-to-back on the exact same clean commit (`5493e983`):

| Metric | Batch 1 Median | Batch 2 Median | Drift |
| --- | ---: | ---: | ---: |
| Unthrottled Cold Today (ms) | 897.9 | 912.3 | +1.6% |
| Constrained 3G Cold Today (ms) | 2,737.8 | 2,741.2 | +0.12% |
| Budget Android Slow 3G Cold Today (ms) | 6,968.6 | 6,969.2 | +0.01% |
| Budget Android Slow 3G Repeat Today (ms) | 1,392.8 | 1,399.1 | +0.45% |
| Budget Android Slow 3G Challenge Retry (ms) | 877.5 | 881.3 | +0.43% |
| Budget Android Slow 3G Resume to Screen 2 (ms) | 878.6 | 885.6 | +0.80% |
| All `dist/` raw / gzip / brotli bytes | 956,764 / 256,579 / 213,365 | 956,764 / 256,579 / 213,365 | **0.00%** |
| Live DOM nodes (Today / Challenge / Month) | 114 / 607 / 1,938 | 114 / 607 / 1,938 | **0.00%** |
| Scroll p95 frame time / dropped frames / long tasks | 16.7 ms / 0 / 0 | 16.7 ms / 0 / 0 | **0.00%** |

> **Repeatability note:** One single unthrottled Repeat Today sample in each batch completed in ~364–371 ms while the other two took ~864–869 ms (due to Chromium's first-paint/networkidle scheduling on unthrottled loopback); throttled profiles showed < 1% median drift across all key metrics. Shared host load can still widen absolute timings on busy machines, so byte counts and multi-run medians should always be evaluated together.

### 4.3 Network, Font, Media & Connectivity Audit

- **External font stylesheet dependency (`src/index.css:1`):** Every page load attempts a render-blocking CSS `@import url('https://fonts.googleapis.com/css2?family=Lora:wght@400;500;600&family=Poppins:wght@400;500;600&display=swap')` (**4 blocked stylesheet requests per sample** across cold load, repeat load, reload, and recovery page). Fallback system fonts rendered cleanly with zero errors when blocked, but on real slow mobile networks an `@import` inside an external CSS bundle adds a serial discovery waterfall (`index.html` → `index-*.css` → `fonts.googleapis.com` → `fonts.gstatic.com/*.woff2`) and blocks CSSOM construction until resolved or failed.
- **Images & media:** Today and the CB1–CB9 text/structured Challenge triggered **0 image requests** (`imageRequests: []`; only static `/favicon.svg` exists in `dist/`). Illustrated Scripture Card artwork (`cdn.sanity.io`) is only loaded when earned cards are displayed in Discoveries/Field Notebook — real image transfer and decode cost must be profiled separately when media-rich cards are exercised.
- **Zero unauthorized traffic:** **0** Sanity direct requests, **0** Supabase requests, **0** unexpected external requests, **0** console errors, **0** uncaught `pageerror`s across all 18 samples (Batch 1 + Batch 2).
- **Redundant Today gateway requests & aborted fetches (Incidental Performance Finding):** On every Today mount (with `activeFocusMonth === currentMonth`), `TodayHost.tsx` (`lines 175–259`) fires **3 uncached gateway requests**:
  1. `GET /api/months/2026-11` (from `loadAuthorizedTodayMonth`)
  2. `GET /api/challenges` (from `loadFocus` → `catalogProvider.loadReleasedCatalog()`)
  3. **`GET /api/months/2026-11` a second time** (from `loadFocus` → `monthProvider.loadMonth(focusMonth)`!)
  On Budget Android Slow 3G, the duplicate month fetch takes **618.5 ms** (vs `306.4 ms` for the first) and is routinely aborted (`net::ERR_ABORTED`, observed 1–2× per run) when the user clicks Retry or navigates away before the redundant request finishes.

---

## 5. Analysis of Significant Performance Bottlenecks

| Rank | Bottleneck | Measured Evidence (R06 Release) | Why It Hurts Budget/Older Android |
| --- | --- | --- | --- |
| **1 (Critical)** | **Monolithic `R06ReaderShell` JS chunk + serial `React.lazy()` startup waterfall** | `index-*.js` (77.7 kB gz) → `R06ReaderShell-*.js` (151.4 kB gz, **556.9 kB raw**) loaded serially on every cold start; **5.67 s** of wire time alone on Slow 3G, plus **4 long tasks (418 ms)** and **516 ms** script duration at 6× CPU. | Low-core ARM CPUs and 2 GB RAM WebViews pay double: serial RTT + wire wait on poor cellular AND parse/compile/GC pressure from 797.5 kB of JS, most of which belongs to unvisited tabs (Library, Collections, More, Month, News, Challenge). |
| **2 (High)** | **Eager `zod` v4 classic bundle inside startup path** | `node_modules/zod` accounts for **260,589 rendered bytes** — the single largest contributor inside `R06ReaderShell-*.js`. | Pulled eagerly before Today can render because `monthProvider.ts`, `navigationModel.ts`, `navigationBrowser.ts`, and statically imported `mapChallenge.ts`/`libraryMonthIndexProvider.ts`/`newsProvider.ts` all import classic `zod`. |
| **3 (High)** | **Render-blocking Google Fonts `@import` in `src/index.css` + legacy `App.css` bundled into R06 CSS** | `R06ReaderShell-*.css` is **145.2 kB raw (22.1 kB gz)** because `R06ReaderShell.tsx:17` imports `../App.css` (72 kB legacy styles) plus all screen CSS; `index.css:1` triggers a render-blocking `@import` to `fonts.googleapis.com`. | On real 3G networks, CSS `@import` delays FCP/LCP by extra DNS + TLS + CSS + font round-trips and increases CSSOM parse time; legacy CSS rules are shipped unused. |
| **4 (Medium-High)** | **Duplicate `GET /api/months/YYYY-MM` + eager `GET /api/challenges` on every Today mount** | Server log & Resource Timing prove 3 API calls (`GET /api/months/2026-11` ×2, `GET /api/challenges` ×1) on every Today load and Exit-to-Today; triggers `net::ERR_ABORTED` on Retry. | Wastes cellular radio time, adds 300–620 ms of redundant gateway traffic on Slow 3G, and runs Zod month validation twice on the main thread for the exact same month payload. |
| **5 (Medium)** | **Unused `react-router` in `index-*.js` entry** | `node_modules/react-router` is **81,109 rendered bytes** inside `assets/index-76gPYUVQ.js`, imported only in `src/main.tsx:3` (`<BrowserRouter>`), unused by R06. | Bloats the critical-path entry bundle that blocks discovery of `R06ReaderShell` on every cold start. |
| **6 (Medium)** | **Month Screen DOM density & memory growth** | 30-day Month Screen mounts **1,938 live DOM nodes** and **13.8–18.0 MB** V8 JS heap (vs 114 nodes / 5.8 MB on Today and 607 nodes / 10–11.8 MB on the full CB1–CB9 Challenge). | Still fine on desktop Chromium, but combined with retained screens (`ReaderScreens.tsx` keeps visited Library/Notebook/SavedScripture mounted) warrants real ~2 GB RAM Android WebView memory testing to verify no OOM eviction. |
| **7 (Low-Medium)** | **Throttled startup CLS (`0.0701`)** | Consistent `0.0701` CLS on Constrained 3G and Slow 3G (0.0000 unthrottled) between initial `<Suspense>` fallback, `"Loading today’s teaching…"`, and hydrated Today card/bottom nav. | Below Google's 0.10 "Good" ceiling today, but reserving layout height for the Today primary card and nav shell would eliminate visible jitter on slow boots. |

---

## 6. Prioritized Optimization Recommendations (For Dev)

> **Scope boundary:** No application code changes were made in this initial baseline phase. Record worthwhile recommendations as bounded candidate Issues for Dev to evaluate; implementation requires owner authorization. **All projected savings below are engineering estimates until measured after implementation.** All recommendations preserve 100% of Alexis's teaching substance and all 9 instructional block types.

| Priority | Bounded Engineering Opportunity | Target Subsystem | Estimated Impact *(Unmeasured Estimate)* | Editorial / Product Risk |
| --- | --- | --- | --- | --- |
| **P1** | **Code-split non-Today routes in `ReaderScreens.tsx` via `React.lazy()`** (`AppLibraryShelfHost`, `ReleasedChallengeHost`, `MonthScreenHost`, `FieldNotebookHost`, `SavedScriptureHost`, `NewsReaderHost`, `AppearanceSettingsScreen`, `AccountProgressScreen`, `FoundationsOverview`, `GuidedAppTutorial`, `FirstUseIntroduction`, `ViewDiscoveriesGallery`) + eliminate the serial `index.js` → `R06ReaderShell.js` waterfall (static entry or `<link rel="modulepreload">` in R06 release builds). | `src/readerShell/chrome/ReaderScreens.tsx`, `src/main.tsx` / `scripts/release/r06-client-build.mjs` | **~45–60% reduction in initial R06 JS** (~70–90 kB gz saved on Today cold start) and removal of 1 full RTT waterfall; eliminates the >500 kB chunk warning and removes `src/components/shelf/*` UI from Today boot. | None (invisible to readers; add clean Suspense loading state on tab transitions). |
| **P1** | **Deduplicate Today gateway fetches & defer `loadReleasedCatalog`** when `focusMonth === currentMonth` (reuse `loadAuthorizedTodayMonth`'s already-validated `MonthDetailResult` and skip fetching `/api/challenges` unless a separate historical focus month actually needs Hub Continue). | `src/readerShell/today/TodayHost.tsx` | Eliminates **2 of 3 eager Today API requests** (67% fewer cold Today API calls), cuts duplicate main-thread Zod parsing, and stops aborted duplicate requests on Retry. | None (preserves fail-closed gateway authorization). |
| **P2** | **Remove unused `<BrowserRouter>` / `react-router` from the R06 entry** (after verifying legacy `App.tsx` doesn't need it either — `grep` shows `src/main.tsx:3` is the sole import in `src/`). | `src/main.tsx`, `package.json` | Removes **~81 kB rendered (~25 kB raw / ~8–10 kB gz)** from `index-*.js` on every cold start. | None (R06 uses its own `useReaderNavigation`). |
| **P2** | **Replace render-blocking CSS `@import` for Google Fonts** in `src/index.css:1` with either self-hosted subsetted `.woff2` (`Lora` + `Poppins`, `font-display: swap`, no third-party DNS/TLS) OR non-blocking `<link>` + `preconnect` in `index.html`. | `src/index.css`, `index.html` (requires Alexis/Aaron visual sign-off for font weights) | Eliminates serial CSSOM-blocking external font waterfall on real 3G/offline devices and ensures zero external font failures in air-gapped/Capacitor environments. | Visual typography check with Alexis if subsetting/self-hosting. |
| **P2** | **Audit & reduce `zod` startup weight** (evaluate `zod/mini` or lightweight schema guards for Today/navigation boundary parsing, keeping full validation semantics while deferring `mapChallenge.ts` with `ReleasedChallengeHost`). | `src/cms/reader/*`, `src/readerShell/navigation/*` | Could remove **~150–220 kB rendered (~40–60 kB gz)** from cold-start JS once combined with P1 route splitting. | None (must preserve strict fail-closed validation contracts and unit tests). |
| **P3** | **Split R06 CSS from legacy `src/App.css`** so R06 does not ship unused legacy prototype styles (`145.2 kB raw / 22.1 kB gz`), and attach per-screen CSS to lazy-loaded routes. | `src/readerShell/R06ReaderShell.tsx`, `src/App.css` | Cuts cold-start CSS by an estimated **~8–14 kB gz** (~50–80 kB raw) and reduces style-recalc work. | Visual regression check across R06 screens. |
| **P3** | **Stabilize Today loading skeleton height** and audit Month Screen DOM count (`1,938` nodes) & retained-screen memory footprint under ~2 GB RAM Android testing. | `src/readerShell/today/TodayHost.tsx`, `src/components/month/MonthScreenView.tsx` | Drives throttled CLS from `0.0701` toward `0.00` and limits peak WebView memory on low-RAM Android. | Minimal; verify accessibility & reflow at 320 px / 200% zoom. |

---

## 7. Proposed Measurable Performance Budgets (**PROPOSALS ONLY — PENDING OWNER APPROVAL**)

> **Important:** The targets below are **unapproved draft proposals** derived from this baseline for Aaron's review. **No budget is currently approved, enforced in CI, or certified as passing.** Physical-device budgets remain **UNVERIFIED** until Tier 1 & Tier 2 hardware measurements are recorded.

| Metric | Measured R06 Baseline (`5493e983`, Emulation) | Proposed Launch Budget *(Unapproved Draft)* | Current Status vs Proposal |
| --- | ---: | ---: | --- |
| **Cold-start eager JS transferred (gzip)** | `229.7 kB` (`229,700 B`) | **≤ `135 kB` gzip** (with no single chunk > `350 kB` raw) | **Exceeds draft** (motivating P1 splitting) |
| **Cold-start eager JS + CSS transferred (gzip)** | `255.3 kB` (`255,272 B`) | **≤ `155 kB` gzip** | **Exceeds draft** (motivating P1 + P3 CSS split) |
| **Repeat-load JS + CSS transferred (warm HTTP cache)** | `0 B` | **`0 B`** (immutable hashed assets) | Meets draft (emulation) |
| **Cold Today → usable CTA — Constrained 3G (4× CPU, 1.6 Mbps)** | `2,738 ms` | **≤ `2,200 ms`** (emulated median) | Exceeds draft (solvable via P1) |
| **Cold Today → usable CTA — Budget Android Slow 3G (6× CPU, 410 kbps)** | `6,969 ms` | **≤ `4,000 ms`** (emulated median) | **Exceeds draft** (solvable via P1 + P2) |
| **Repeat Today → usable CTA — Budget Android Slow 3G** | `1,393 ms` | **≤ `1,500 ms`** (emulated median) | Meets draft (emulation) |
| **Today → Challenge open / Retry recovery — Constrained 3G** | `382 ms` | **≤ `500 ms`** (synthetic gateway; real-network budget set post-staging) | Meets draft (emulation) |
| **Long-form CB1–CB9 Challenge scroll p95 frame time (6× CPU)** | `16.7 ms` (`0` dropped > 33.3 ms) | **≤ `24 ms` p95** and **≤ 2% dropped frames > 33.3 ms** | Meets draft (emulation) |
| **Interactive Challenge blocks (Reflection / Optional Study / Screen Next, 6× CPU)** | `63–101 ms` | **≤ `150 ms`** tap-to-visible | Meets draft (emulation) |
| **Cold Today CLS (throttled)** | `0.0701` | **≤ `0.05`** (hard ceiling `< 0.10`) | Minor excess (P3 skeleton) |
| **Tier 1 real budget Android (~2 GB RAM) Cold Today (Wi-Fi / Slow 3G)** | **UNVERIFIED** | **≤ `2,500 ms` Wi-Fi / ≤ `4,500 ms` Slow 3G** | **UNVERIFIED** |
| **Tier 1 real budget Android (~2 GB RAM) WebView RSS & background resume** | **UNVERIFIED** | **Zero OOM crash / zero lost reading position after 30 s background** | **UNVERIFIED** |
| **Uncaught `pageerror`s / unexpected external requests / failed retries** | `0` | **`0`** (hard correctness gate) | Meets draft (emulation) |

---

## 8. Recommended Real-Device & Constrained-Network Acceptance Matrix

Emulation guides engineering optimization, but **cannot replace real-device validation** for R21 / R20 launch readiness.

| Tier | Target Hardware / Runtime | Network & Fault Conditions | Evidence Required Before Public Launch | Current Status |
| --- | --- | --- | --- | --- |
| **Tier 1 (Launch-gating Budget / Older Android)** | Physical ~2 GB RAM Android handset (e.g., entry-level Android Go or older Android 10–12 phone); test **both Chrome mobile AND installed Capacitor Android APK (Android System WebView)**. Record exact model, RAM, Android OS, Chrome, and WebView versions. | Standard Wi-Fi, real/throttled Slow 3G (~400 kbps, 300 ms RTT), and mid-request Airplane Mode drop + reconnect recovery. | Cold & repeat Today launch; Today → long CB1–CB9 Challenge; natural touch fling scroll; `Large` text + Android system font scaling (no overflow); reading-position resume after app kill & 30 s background under memory pressure; `adb shell dumpsys meminfo` RSS across Today/Challenge/Month/Collections; offline/retry error recovery. | **UNVERIFIED** |
| **Tier 2 (Representative Mainstream Android)** | Physical mid-range Android phone (4–8 GB RAM, Android 13–15); Chrome + Capacitor APK. | Standard cellular/Wi-Fi + throttled/interrupted transition. | Same core journey, touch scroll smoothness, memory baseline, and real Cloudflare staging + Sanity media/font loading. | **UNVERIFIED** |
| **Tier 3A (Emulated Unthrottled Chromium)** | Headless Chromium `156.0.8078.4`, `390×844` touch viewport on Linux x64 (`i5-6500`). | 1× CPU, loopback gzip HTTP server, CDP-blocked Google Fonts. | Automated `r06-release` baseline (`PERF_RUNS=3`). | **MEASURED (Emulation only)** |
| **Tier 3B (Emulated Constrained 3G Chromium)** | Same desktop Chromium mobile viewport. | 4× CPU, 150 ms RTT, 1,638 kbps down / 786 kbps up, offline drop & HTTP 503 retry. | Automated `r06-release` baseline (`PERF_RUNS=3`). | **MEASURED (Emulation only)** |
| **Tier 3C (Emulated Budget Android Slow 3G Chromium)** | Same desktop Chromium mobile viewport. | 6× CPU, 300 ms RTT, 410 kbps down / 410 kbps up, offline drop & HTTP 503 retry. | Automated `r06-release` baseline (`PERF_RUNS=3`). | **MEASURED (Emulation only)** |

---

## 9. Compatibility & Limitations

- **Not directly comparable to prior R21 reports:**
  - `r21-baseline-v1` ([r21-1-emulated-baseline-summary.md](r21-1-emulated-baseline-summary.md)) profiled the frozen legacy prototype (`src/App.tsx`, statically bundled teachings).
  - `r21-connected-v1` ([r21-connected-reader-performance.md](r21-connected-reader-performance.md), Birch Falcon #256) profiled the earlier feature-gated `src/App.tsx` connected build with Playwright `context.route()` (which disabled HTTP caching) and 32 `statementBlock` items.
  - `r21-r06-release-v1` (this report) profiles the **actual guest-only R06 release artifact** with real HTTP caching, gzip wire compression, CDP memory metrics, and all 9 instructional block types (CB1–CB9). Existing `prototype`, `connected`, and `perf:compare` commands remain intact and backward compatible (`perf:compare` cleanly rejects `r21-r06-release-v1` at the schema boundary).
- **Known limitations of this initial baseline:**
  - Desktop x86-64 CPU throttling does not replicate mobile ARM thermal throttling, eMMC flash I/O, Android System WebView cold-start IPC, or 2 GB RAM OS process eviction.
  - V8 `JSHeapUsedSize` (5.7–18.0 MB) measures JavaScript heap only, not full browser/WebView native RSS (compositor tiles, font/image bitmaps, Blink/Skia allocations).
  - Synthetic loopback gateway responses do not include real Cloudflare Worker cold starts, Sanity upstream query latency, TLS handshakes, or illustrated Scripture Card image payloads.
  - External Google Fonts were intentionally blocked for offline determinism; real-network font swap latency/CLS must be measured separately on Tier 1/Tier 2 devices or staging.
  - CI cost boundary respected: no heavy Playwright benchmark job was added to `.github/workflows/ci.yml`; lightweight contract/fixture/server/report unit tests run under the existing `npm run test:performance` step.
