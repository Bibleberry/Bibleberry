# Willow Xylem #422 — tablet composition evidence

## Identity and artifact provenance

- Implementer: OpenAI Codex (GPT-6); GitHub account: `ContraPhilosophy`.
- Session link/identifier: unavailable in this workspace session.
- Accountable coordination: Development Management (Dev).
- Branch: `test/issue-422-willow-xylem`.
- Base: current accepted `main` at `136cbbddc2fa148d452f9282667bde9d576d926f` (tree `4b2e8c1f690f1e5649d972ec243ec0943088b2b2`).
- Browser target: Chromium 156.0.8078.79, Playwright 1.64.1, Linux x64.
- Release artifact: `r06-staging-guest`, production mode, built with Node 24.22.1 / npm 11.9.0 / TypeScript 5.9.3 / Vite 7.3.7 / Wrangler 4.158.0.
- Artifact SHA-256: `3ac2dd44c3569be775f4a80b7c848cfb86cbfa33080b0094c519790706f21b00`.
- Manifest SHA-256: `9ab1f995d0bf4a37f2db6247954b3ff26a17de484572e0dc4b5d0e0df04ecfad`.
- The `r06-preflight` build and verify commands pinned and verified the above source commit and artifact manifest. The tablet run set `R06_G09_ARTIFACT_DIR` to that verified artifact's `dist/` directory. The helper remains compatible with ordinary Playwright discovery/CI by using its accepted in-process release-profile build when the artifact variable is absent.

## Commands and results

- `npx playwright test --config tests/readerShell/playwright.config.ts tablet-composition/shell.spec.ts --list` — **6 tests discovered in 1 file**.
- `PLAYWRIGHT_BROWSERS_PATH=/workspace/.bibleberry-playwright-system R06_G09_ARTIFACT_DIR=/tmp/willow-xylem-r06-artifact/dist npx playwright test --config tests/readerShell/playwright.config.ts tablet-composition/shell.spec.ts` — **6 passed** in 9.7 seconds against the verified preflight artifact.
- `npx eslint tests/readerShell/tablet-composition/shell.spec.ts` — passed.
- The release-artifact provenance check passed with `node scripts/release/r06-preflight.mjs verify 136cbbddc2fa148d452f9282667bde9d576d926f 9ab1f995d0bf4a37f2db6247954b3ff26a17de484572e0dc4b5d0e0df04ecfad /tmp/willow-xylem-r06-artifact`.
- Two earlier invocations failed before application assertions: the first supplied the artifact root instead of its `dist/` directory; the second did not point Playwright at the installed Chromium cache. Both were corrected. They are harness setup errors, not product failures.

## Measured layout

All measurements are CSS pixels from browser viewport emulation. The four persistent navigation buttons were visible and each met or exceeded 44×44 px.

| Emulation | Content pane | Reader side padding | Navigation targets | Document width |
|---|---:|---:|---:|---:|
| 768×1024 portrait, default text | 624.7 px | 38.4 px each side | 110.3×44 px each | 768 px |
| 1024×768 landscape, default text | 880.7 px | 48 px each side | 110.3×44 px each | 1024 px |
| 768×1024 portrait, 200% root text | 482.5 px | 38.4 px each side | 220.5×54.4 px each | 768 px |
| 1024×768 landscape, 200% root text | 738.5 px | 51.2 px each side | 220.5×54.4 px each | 1024 px |

At both default sizes, the reading column is centered within the remaining reader pane and the document has no horizontal overflow. At 200%, content grows vertically and remains scrollable in the reader viewport; document width remains equal to the viewport width. Persistent navigation remained visible when the reader content was scrolled. In landscape, the reader pane has 48 px side padding at default text and 51.2 px at 200%.

The current shell uses a left-side vertical navigation rail at both tablet widths (143.3 px wide at default text). The reading column is centered in the available pane, whose center is 71.6 px right of the full viewport center because of that rail. This is an observed existing layout behavior, not a changed rule. The responsive contract does not prescribe navigation placement; Development Management/Independent Review should confirm that centering within the remaining reader pane is the intended interpretation of the tablet composition. Quartz Ridge #419 owns any primary-navigation correction.

## Browser coverage

- Today → Month → Challenge → return. Challenge screen 2 of 3 survived rotation from portrait to landscape; Exit returned to the same Month, challenge row focus, and saved scroll position. Rotating back to portrait preserved the same context and position.
- Library, Collections, and More navigation worked through the persistent navigation.
- Keyboard activation changed navigation destinations; `:focus-visible` produced a nonempty outline. Monthly Introduction close and Card viewer Escape both restored focus to their invoking controls.
- Under `prefers-reduced-motion: reduce`, no inspected element reported an animation or transition duration above 0.01 seconds.
- The browser context aborted external HTTPS requests; the gateway remained deterministic and synthetic. This uses fallback font metrics, not evidence for successful font delivery.

## Screenshots

- `portrait-today.png` and `landscape-today.png` — baseline composition.
- `portrait-200-percent-library.png`, `portrait-200-percent-library-scrolled.png`, and `landscape-200-percent-library.png` — 200% text and scrolling.
- `landscape-library-keyboard-focus.png` — visible keyboard focus.
- `landscape-challenge-screen-2.png` and `portrait-month-restored.png` — orientation change, reading position, and return context.
- `portrait-month-introduction-restored.png` and `landscape-scripture-card-viewer.png` — overlay/viewer presentation and dismissal flows.

## Limits and findings

- This is Chromium viewport emulation only. No physical tablet, real screen reader, or live staging gateway was used. Synthetic fixtures are not service evidence. The result does not claim M1 or M2 acceptance.
- No tablet browser assertion failed in the final run. Review still needs to disposition the recorded side-rail/centering interpretation.
- The Git push response also reported two moderate default-branch dependency vulnerabilities. Alert details were not available from that response and were not investigated in this tablet assignment; Development Management should inspect the repository's existing security alerts.
