# Xenon Yard CSS delivery evidence

Assignment [#459](https://github.com/Bibleberry/Bibleberry/issues/459) compares canonical guest-only R06 and ordinary flag-off production builds at accepted launch base `6021f7225ea80a8a61178041ffd8fccdb12786b1`. The dispatch identified `edd980f06797aaf8d9b5d1b78e26cae957437fcf`. Accepted main advanced through Quartz Ridge #458, Copper Dune #463 and North Orchid2 #464 before implementation. None changed the stylesheet boundaries. Ember Fjord #466 merged during verification and changed only two product documents.

## Selector ownership

The pre-change audit used the canonical Rollup module graph, including lazy chunks, and cross-checked the class references in the ordinary application, optional legacy flag paths and test harnesses. A class name appearing in a TypeScript type, prose string, or inside a different class name was distinguished from a DOM class. Selector lists, media queries, descendant anchors and temporary states such as `.is-active`, `.is-current`, `.is-selected`, `.is-visible` and `[open]` were included. Chromium coverage was used to measure work on cold Today. Route ownership came from the callers and component trees.

| Source and surfaces | Stylesheet ownership |
| --- | --- |
| Legacy first-open and app frame, desktop rail, fixed mobile navigation, wordmark, Today preview and article, Archive rows, Foundations and discipline detail, More settings/reminders/Journey, toast | `legacyApp.css`, imported by `App.tsx` |
| Legacy formation entries and worksheet/memorization controls, Developer Studio, fixture and pilot entry controls | `legacyApp.css`, including their breakpoint and interactive-state rules |
| Today, first-use and replay, Challenge, Month/Discoveries, Library/Shelf and Foundations overview, Collections/Notebook/Saved Scripture and Card viewer, More/News/Appearance and fallback or error states | Existing shared and component styles. `App.css` retains type and controls, page layout, reduced motion, `.sr-only`, empty states and shared switch states. |
| Legacy Month preview and Hub Continue, shared release/pilot Challenge renderer, CMS preview and Interactive Challenge Lab | Retained the notice/continuation groups and the combined Challenge group in `App.css`. The released renderer uses `lab-*` classes for its controls and teaching blocks. |

A PostCSS comparison expanded top-level selector lists, then matched each arm by media condition, selector text, ordered declarations and importance. All 796 arms were preserved exactly once across the two source sheets: 355 shared and 441 legacy. The original relative order within each sheet projection was preserved. For flag-off, shared rules load before legacy rules. Legacy overrides such as the formation prayer paragraph and More heading retain their existing specificity. The browser comparison exercises the combined cascade with both profiles.

The canonical guest builder already replaces the legacy App module, so its entry stylesheet excludes the legacy import. This leaves its single HTML-linked style request and existing lazy CSS imports in place. The four emitted guest route CSS files were byte-identical across builds. New route splitting was left out because the retained components and rules span the eager Challenge/Month path, the lazy destinations and legacy. The ordinary flag-on build retains the existing statically imported legacy App stylesheet. The savings apply to the canonical guest artifact.

## Reproduce

Use the repository's locked dependencies and Playwright Chromium. Build flag-off output with ordinary Vite flags from each exact commit. Run the commands from a clean checkout at each revision, with a separate output directory for each.

```sh
node scripts/release/r06-preflight.mjs build <commit-sha> <guest-output> <npm-cache>
node scripts/release/r06-preflight.mjs verify <commit-sha> <manifest-sha256> <guest-output>
npm run build -- --outDir <legacy-output>
```

Run the paired comparison from the Xenon Yard branch:

```sh
node --experimental-strip-types tests/readerShell/css-delivery/compare.ts \
  <evidence-output> <baseline-guest-output>/dist <baseline-legacy-output> \
  <candidate-guest-output>/dist <candidate-legacy-output>

R06_G09_ARTIFACT_DIR=<candidate-guest-output>/dist \
  npx playwright test --config tests/readerShell/playwright.config.ts \
  g09-connected notebook-journeys tablet-composition responsiveAccessibility.spec.ts
npm run test:smoke
```

The comparison uses fresh Chromium contexts, loopback gzip, synthetic gateway responses, frozen fixture date and DPR 1. It measures encoded, decoded and transfer bytes through Resource Timing and reports Chromium CSS usage as the count of UTF-8 bytes in tracked rule ranges. Its paired PNGs and computed styles and geometry are written into the evidence output. It checks the HTML-linked app CSS is available when the first reader or legacy shell appears, before measuring settled screenshots. Screens include all nine Challenge formats on Opening, expanded reflection and study, Deepening, Closing, Today, first Library/Collections/More visits and the legacy Foundations/Archive/teaching/More routes. Browser suites add keyboard, 200% text, Notebook, landscape tablet, onboarding and error paths.

The default comparison blocks external fonts. To repeat with real Lora and Poppins faces, set `CSS_COMPARE_FONT_FIXTURE` to a scratch directory with the four upstream TTFs below. The comparison serves a deterministic font stylesheet and binaries locally at their existing request origins. It checks all six family/weight combinations load before capturing. No font fixture goes into the application or this repository.

```sh
revision=5026800714d07231937d92eb4cceabf06e05d74e
source="https://raw.githubusercontent.com/google/fonts/$revision/ofl"
curl -fsSL "$source/lora/Lora%5Bwght%5D.ttf" -o "$fixture/Lora.ttf"
for style in Regular Medium SemiBold; do
  curl -fsSL "$source/poppins/Poppins-$style.ttf" -o "$fixture/Poppins-$style.ttf"
done
CSS_COMPARE_FONT_FIXTURE="$fixture" node --experimental-strip-types \
  tests/readerShell/css-delivery/compare.ts <evidence-output> \
  <baseline-guest-output>/dist <baseline-legacy-output> \
  <candidate-guest-output>/dist <candidate-legacy-output>
```

| Font fixture file | SHA-256 |
| --- | --- |
| Lora.ttf | `822a6621ccbe8d97d20ac88c1c41f5615c9c2c202eaa75f272cd452aac6475a7` |
| Poppins-Regular.ttf | `7e65201e9b79159e2300267cc885e16c8dcef2424cdfa09a29bfb0980a94a7ba` |
| Poppins-Medium.ttf | `90373e7d838d32468438fc3e152dca0bdb12edcab99ea639f158790b1ba1fd05` |
| Poppins-SemiBold.ttf | `d3bf1bdaf0550e83da9ac0b1d1d9fe6db086835a83aa28578e609a394b9a0286` |

The fixture tests cover upstream font families and weights locally. Live Google Fonts delivery, physical-device rendering, native WebViews and device performance were outside this measurement.

## Results

All transfer figures are browser Resource Timing bytes on cold Today. Gzip is the encoded response body. Transfer includes HTTP overhead. Coverage numbers describe Chromium's used CSS rule ranges for that surface.

| Profile | Raw bytes before → after | Gzip bytes before → after | Transfer bytes before → after |
| --- | ---: | ---: | ---: |
| Canonical guest | 121,196 → 85,799 (−29.2%) | 20,162 → 14,781 (−26.7%) | 20,462 → 15,081 |
| Flag-off legacy | 101,886 → 101,956 | 17,027 → 17,340 (+1.8%) | 17,327 → 17,640 |

Guest Today at 390px used 7,893 CSS bytes in both runs with blocked fonts. Its used share rose from 6.5% to 9.2%. Legacy Today used 12,519 → 12,522 bytes at 375px and 10,927 bytes at 1280px in both runs. The source split preserves the original selectors and declarations. Reordering disjoint CSS changes minifier merging and gzip compression in the ordinary artifact.

| Screenshot with upstream fonts loaded | Matching before/after SHA-256 |
| --- | --- |
| [Guest Today at 390px](screenshots/guest-390-today.png) | `e3f456e46828ba94fa4e2c680d367403181741746bd6ab39298026ea240c2979` |
| [Flag-off teaching at 375px](screenshots/legacy-375-teaching.png) | `2fc938b034870b598181b08d2064a6a84555b341b352f3f435b1527fdf2dfff1` |

System-dark emulation applied the existing dark root attribute in the flag-off legacy profile. The accepted guest artifact used its standard palette under the same setting. The tablet comparison records the initial root attribute and applies the existing dark token selector as a test fixture, then compares the resulting styles and geometry. Browser comparisons normalize equivalent OKLCH and OKLab values and allow at most 20 antialiasing pixels to differ by one channel level.

Node 24.22.1, npm 11.9.0, Vite 7.3.7, TypeScript 5.9.3, Wrangler 4.158.0 and system Chromium 156.0.8078.79. The PR records the exact candidate manifest digest and test results.
