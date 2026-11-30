# Harbor Iris — Issue #437 measurement evidence

**Measurement baseline:** accepted `main` `373b42cbfc29e817a677259be12a271d02beb19b` (#431), measured in an untouched worktree. Before PR submission, the candidate was rebased onto subsequently advanced accepted `main` `397ce0a25715b64ae8e86641aea45d49beaf71a7` (#425); implementation files are unchanged.  
**Method:** Chromium via `tests/readerShell/issue-437/measure.mjs`; Vite app with synthetic authorized November fixtures; current-month gateway response delayed 1,200 ms; `PerformanceObserver('layout-shift')` excludes entries with recent input and records source nodes. The same script and Chromium binary (`/usr/bin/chromium`) ran against an untouched worktree at accepted `main` and the candidate. All scenarios used `prefers-reduced-motion: reduce`.  
**CTA criterion:** no primary CTA while the schedule is loading; authorized CTA appears after the delayed gateway response.

## Baseline and candidate

| Viewport / condition | Baseline Today hydration CLS | Candidate Today hydration CLS | Header/card while loading → authorized | CTA / overflow |
|---|---:|---:|---|---|
| 320 px | 0.06093 | 0.00082 | Header 40.3 px → 62.8 px baseline; candidate 62.8 px in both states. Card 112 px → 212 px baseline; candidate 224 px in both states. | unavailable → available; no horizontal overflow |
| 375 px | 0.06084 | 0.00081 | Same behavior as 320 px | unavailable → available; no horizontal overflow |
| 768 px tablet | 0.04603 | 0.00155 | Baseline header 40.3 px; candidate 62.8 px. Candidate card 224 px while loading and 202 px authorized. | unavailable → available; no horizontal overflow |
| 320 px, 200% text | 0.02159 | 0.00025 | Candidate expands naturally to 457 px loading and 732 px with full authorized teaching; no clipping. | unavailable → available; no horizontal overflow |
| 375 px, Arial fallback on teaching title | 0.06084 | 0.00081 | Candidate title uses Arial, retains flow and full content. | unavailable → available; no horizontal overflow |
| 320 px, long authorized title | 0.11867 | 0.00878 | Candidate card grows to 287 px; title wraps to 100 px. | unavailable → available; no horizontal overflow |

Both baseline and candidate recorded a 0.02125 body shift during common shell startup at every viewport. Tablet runs also recorded an intermittent 0.17908 shift sourced to `.r06-viewport` during shell startup; it occurs on untouched `main` and is separate from delayed Today content hydration. This issue changes neither navigation nor shared shell geometry.

## Font and content attribution

Both baseline and candidate reported `document.fonts.status === "loaded"` at the loading-state sample and after gateway hydration, with no `loading`/`loadingdone` events during the controlled delay. The reduction is therefore attributed to Today content hydration, not a measured font swap. The 200% text baseline hydration CLS was 0.02159; the candidate was 0.00025. The long-title baseline was 0.11867; the candidate was 0.00878. The fallback-font scenario explicitly applies Arial to the teaching title. This setup does not force an actual slow web-font download; font delivery remains Umber Vale’s ownership under #431, and no font-loading code was changed here.

## Retry and checks

- Focused stale-response retry/re-entry test through the existing reader-shell config — passed twice serially. An earlier run launched alongside build/lint/tests failed to reach its expected error heading; the isolated run and two-repeat serial run passed. The local-only wrapper imports `tests/readerShell/playwright.config.ts` and overrides the system Chromium executable; it is not checked in.
- `npm run test:reader-shell` — passed (93 tests).
- `npm run build` — passed. Vite emitted existing dependency annotation, chunk-size, and mixed static/dynamic import warnings.
- `npm run lint` — passed.
- `node --experimental-strip-types --test tests/ci/ci-coverage-repair.test.ts` — passed (6 tests), including verification that every checked-in Playwright suite config is invoked by a hosted workflow. The redundant Issue #437 config was removed.
- `node --experimental-strip-types tests/readerShell/issue-437/measure.mjs` — six layout scenarios above passed observationally; it is a measurement script, not a CI test.

## Limitations

The tests use deterministic synthetic gateway data in local Chromium, not a production network profile or real font CDN delay. The initial concurrent focused-test attempt failed to reach its expected error heading; the subsequent isolated test and two serial repetitions passed, so a transient timing sensitivity remains possible. The tablet shell-startup shift remains outside this TodayHost/CSS scope. Retry uses the existing stale request / re-entry browser test; a dedicated delayed-retry CLS trace was not collected. No production data, services, or external state were changed.
