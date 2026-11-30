# Quartz Ridge | Issue #419 evidence

## Checkpoint and reproduction

Rechecked accepted `main` at `b18e3d79ea37a4bedcbb766cc659406213fb484b`. Its existing R06 navigation test aborts all external HTTPS requests, including Google Fonts, and checks 320px and 375px at normal and 200% root text. On this host the current main passes both viewport cases with a two-row 200% navigation. This does not reproduce the earlier three-row fallback observation recorded as F5 in `docs/testing/r06-connected-acceptance.md`.

The focused Quartz Ridge test adds a locally controlled wide fallback (`monospace`) at 200% text, with no live font request. On Chromium 156, both viewports remained two rows with complete text and 44px+ controls:

| Viewport | Rows | Button height | Reader height / 640px | Nav height | Document width |
| --- | ---: | ---: | ---: | ---: | ---: |
| 320px | 2 | 47.19px | 512.63px (80.1%) | 127.38px | 320px |
| 375px | 2 | 47.19px | 512.63px (80.1%) | 127.38px | 375px |

The test captures screenshots under `test-results/issue-419/` and asserts two rows, full text within each button, 44px minimum dimensions, at least 75% reading height, fixed navigation after independent reader scrolling (covered by the existing responsive test), and no horizontal document overflow. Tablet composition and flag-off legacy regression checks are recorded in the PR.

## Limits and disposition

The browser harness blocks external requests and this checkout contains no Lora/Poppins font binaries. The browser therefore exercises the app's declared Poppins stack with a system fallback, plus the controlled monospace stress fallback; it does **not** prove metrics for the actual Lora/Poppins binaries. A truly offline test using the exact font binaries would need checked-in test fixtures or another authorized deterministic source, outside the dispatched file ownership. No CSS correction is justified by the current main reproduction: the existing 2×2 and 75% assertions pass across both available fallback profiles. This PR adds focused evidence and coverage without changing navigation styling; Independent Review should disposition the actual-font evidence limitation.

Environment: Linux container, Playwright 1.64.1 using the installed system Chromium 156 through a local executable-path shim. The pinned Playwright Chromium 1248 download was rejected with HTTP 403. These results are local browser evidence, not hosted CI, physical-device or screen-reader qualification.
