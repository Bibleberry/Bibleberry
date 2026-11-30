# Quartz Ridge2 | Issue #419

The opt-in responsive suite exercises pinned Lora and Poppins fonts and both fallback controls against the exact verified R06 guest artifact. Each run uses a fresh Chromium browser context per width and font profile, a loopback static server, synthetic gateway fixtures and a fixed date. Browser requests for the Google Fonts stylesheet and font binaries are fulfilled locally at their existing origins. Other external requests are blocked except for the synthetic gateway responses explicitly routed by the spec.

## Prepare fixtures

Use the Google Fonts repository at revision [5026800714d07231937d92eb4cceabf06e05d74e](https://github.com/google/fonts/tree/5026800714d07231937d92eb4cceabf06e05d74e/ofl), as documented by [Xenon Yard #470](https://github.com/Bibleberry/Bibleberry/pull/470). Both font projects publish under the SIL Open Font License 1.1. Keep the original copyright and license texts alongside the unmodified binaries in scratch storage.

```sh
set -eu
scratch=$(mktemp -d)
fixture="$scratch/fonts"
mkdir "$fixture"
revision=5026800714d07231937d92eb4cceabf06e05d74e
source="https://raw.githubusercontent.com/google/fonts/$revision/ofl"

curl -fsSL "$source/lora/Lora%5Bwght%5D.ttf" -o "$fixture/Lora.ttf"
for style in Regular Medium SemiBold; do
  curl -fsSL "$source/poppins/Poppins-$style.ttf" -o "$fixture/Poppins-$style.ttf"
done
for family in lora poppins; do
  curl -fsSL "$source/$family/OFL.txt" -o "$fixture/$family-OFL.txt"
done
sha256sum "$fixture"/*
```

| File | SHA-256 |
| --- | --- |
| Lora.ttf | `822a6621ccbe8d97d20ac88c1c41f5615c9c2c202eaa75f272cd452aac6475a7` |
| Poppins-Regular.ttf | `7e65201e9b79159e2300267cc885e16c8dcef2424cdfa09a29bfb0980a94a7ba` |
| Poppins-Medium.ttf | `90373e7d838d32468438fc3e152dca0bdb12edcab99ea639f158790b1ba1fd05` |
| Poppins-SemiBold.ttf | `d3bf1bdaf0550e83da9ac0b1d1d9fe6db086835a83aa28578e609a394b9a0286` |
| lora-OFL.txt | `1d9a970809ac804b582a6ce7f0ebc4e7fefcbfd7ff6299cad35ee656a21be716` |
| poppins-OFL.txt | `6be04893d770899a015649c7aa3b582f871b272f8747a92b78b17c3e5c8b2573` |

## Run against the canonical artifact

Use the repository's pinned Node version, installed project dependencies and Playwright Chromium. Record the manifest digest emitted by the artifact build. The spec verifies the source commit, manifest digest and every artifact file before starting the accepted production bundle server.

```sh
sha=$(git rev-parse HEAD)
artifact="$scratch/r06"
node scripts/release/r06-preflight.mjs build "$sha" "$artifact"
# Set manifest_sha to the manifestSha256 printed by the build.
node scripts/release/r06-preflight.mjs verify "$sha" "$manifest_sha" "$artifact"

R06_QUARTZ_FONT_FIXTURE="$fixture" \
R06_QUARTZ_SOURCE_SHA="$sha" \
R06_QUARTZ_MANIFEST_SHA256="$manifest_sha" \
R06_G09_ARTIFACT_DIR="$artifact/dist" \
npx --no-install playwright test --config tests/readerShell/playwright.config.ts \
  responsiveAccessibility.spec.ts --reporter=list,html --output "$scratch/results"

R06_G09_ARTIFACT_DIR="$artifact/dist" \
npx --no-install playwright test --config tests/readerShell/playwright.config.ts \
  '(g09-connected/journeys|tablet-composition/shell)\.spec\.ts$' --grep 'legacy regression|tablet'
```

The run attaches geometry, actual glyph-family and PostScript names from Chromium, the six family/weight probes, and viewport and focus screenshots. Open the HTML report or inspect the attachments. The intended-font cases fail on missing or corrupt fixtures, missing loaded faces, or fallback glyphs. An ordinary responsive run with no `R06_QUARTZ_*` variables runs the existing dev-server checks and reports the six canonical cases as skipped. Fixture preparation can be performed once and reused offline during browser execution.

## Pre-integration measurements

The initial verified artifact included accepted Zephyr Anchor [#468](https://github.com/Bibleberry/Bibleberry/pull/468). Xenon Yard [#470](https://github.com/Bibleberry/Bibleberry/pull/470) was open at measurement time. This run establishes a reproduction ahead of the required combined-main replay.

| Artifact identity | Value |
| --- | --- |
| Source commit | `9f418f56c1acf802f828ad8887e58d9518052218` |
| Manifest SHA-256 | `3f140e52f929f7c36a4d9b087c5e60881a943776d5d2cba2fb3195e353595eac` |
| Artifact SHA-256 | `8ccd8fa032450d7ddfb1e575880c03b81aac3a189e52805b2b1d9bb19fdc1b0f` |

Linux x64, Node 24.22.1, Playwright 1.64.1 and system Chromium 156.0.8078.79. Chromium reported custom glyphs for Lora variable at requested weights 400, 500 and 600, and `Poppins-Regular`, `Poppins-Medium` and `Poppins-SemiBold` for the three Poppins weights. At both widths and scales the active Today tab rendered with `Poppins-SemiBold` and the other tabs with `Poppins-Regular`. The blocked-font control used Liberation Sans. The monospace control used DejaVu Sans Mono and explicitly kept the same 16px/32px tab text sizes. Chromium's generic monospace default otherwise yields 13px/26px on this host, which explains why the existing smaller monospace stress case can pass.

At normal text, all six profiles used one row, with a 57px navigation bar and 583px of reading height. At 200% text on a 640px-high viewport:

| Width | Font profile | Tabs per row | Min. target height | Reader height | Nav height |
| ---: | --- | --- | ---: | ---: | ---: |
| 320px | Intended | **2 / 1 / 1** | 54.39px | **435.83px (68.1%)** | 204.17px |
| 320px | System | 2 / 2 | 54.39px | 498.22px (77.8%) | 141.78px |
| 320px | Monospace at 32px | **2 / 1 / 1** | 54.39px | **435.83px (68.1%)** | 204.17px |
| 375px | Intended | 2 / 2 | 54.39px | 498.22px (77.8%) | 141.78px |
| 375px | System | 2 / 2 | 54.39px | 498.22px (77.8%) | 141.78px |
| 375px | Monospace at 32px | 2 / 2 | 54.39px | 498.22px (77.8%) | 141.78px |

The two failing profiles put Today and Library at y=448.83px, Collections at y=511.22px and More at y=573.61px. All checks for label fit, 44px targets, horizontal overflow, fixed navigation, keyboard activation, visible focus, tab destinations and Today focus/scroll restoration passed in these cases. The geometry suite reported **4 passed, 2 failed**. The 320px intended-font 200% viewport screenshot had SHA-256 `1beab93995508e7ddc593c04ca8adda8674603801a85289129a9737eb81a767a`. The corresponding 32px monospace screenshot had SHA-256 `93affa8800bd0d2539fb0f027899b93d7f6d11a8eca795a9fecfcd250928b04d`. The exact screenshot and JSON evidence are reproduced by the opt-in command.

The ordinary responsive suite reported **7 passed, 6 opt-in cases skipped**. The exact-artifact tablet and separate flag-off legacy regression selection reported **7 passed**. The reader-shell unit suite reported **93 passed**. A fixture check accepted the valid set and rejected a missing directory and a modified TTF. The run used Chromium desktop emulation with synthetic gateway content. Physical phones, native WebViews, screen readers, operating-system text scaling and live Google Fonts delivery remain unverified.

Dev has the reproduced failure and owns coordinating the CSS disposition. Independent Review owns technical disposition. See the [Issue #419 measurement correction](https://github.com/Bibleberry/Bibleberry/issues/419#issuecomment-7279020379).

## Quartz Ridge3 | combined-main correction

### Reproduction and result

The combined accepted main at `faca74ab746bcf105ddd1557124c0fe463006740` reproduced the diagnosed 320px/200% defect in the unchanged six-profile suite. Poppins and the size-matched DejaVu Sans Mono control each wrapped `2 / 1 / 1`; reader height was `435.83px` (`68.1%` of 640px), below the `480px` floor. The other four profiles passed. The strict run reported 11 passed, 2 failed.

Quartz Ridge3 keeps navigation labels on one line, wraps the four controls as two rows at 200% text, and preserves the single normal-text row. The final Chromium geometry is identical at both widths:

| Width | Scale | Tabs per row | Reader height | Reading area | Nav height |
| ---: | ---: | --- | ---: | ---: | ---: |
| 320px | 100% | 4 | 583px | 91.1% | 57px |
| 320px | 200% | 2 / 2 | 505.22px | 78.9% | 134.78px |
| 375px | 100% | 4 | 583px | 91.1% | 57px |
| 375px | 200% | 2 / 2 | 505.22px | 78.9% | 134.78px |

All three font profiles passed at both widths and scales (12 combinations): pinned Poppins, Liberation Sans fallback, and size-matched DejaVu Sans Mono. Chromium's rendered glyph evidence reported Poppins Regular/SemiBold, Liberation Sans/Bold, and DejaVu Sans Mono/Bold respectively. Labels fit on one line, controls remained at least 44px, focus and destinations passed, navigation stayed fixed, and document/reader widths matched the viewport.

### Screenshots

The six screenshots below are the 200% test attachments from the exact verified artifact run. Each is 320×640 or 375×640 pixels.

- [320px Poppins](evidence/quartz-ridge3-320-intended-200.png)
- [320px system fallback](evidence/quartz-ridge3-320-system-200.png)
- [320px size-matched monospace](evidence/quartz-ridge3-320-monospace-200.png)
- [375px Poppins](evidence/quartz-ridge3-375-intended-200.png)
- [375px system fallback](evidence/quartz-ridge3-375-system-200.png)
- [375px size-matched monospace](evidence/quartz-ridge3-375-monospace-200.png)

### Verification and limits

The combined-main baseline artifact was built and verified from `faca74ab746bcf105ddd1557124c0fe463006740`; its manifest SHA-256 was `278576edd54fc4596f1e7218cf9527b17811460e9dff76e5b7c1373491cdf6a8` and artifact SHA-256 was `4caab83d3700c89a75c471763e498b191c0d5a1e1f49f55aa85a57d70fa077d3`.

The corrected artifact was built and verified from `b8c89f7dee0b2b9f1c8fa04bfe95d70bff394eb6`; manifest and artifact digests are recorded in the Quartz Ridge3 PR. Its six canonical profiles plus seven ordinary responsive cases passed (13/13). The canonical G09, Notebook, tablet and separate flag-off legacy selection passed 25/25. Reader-shell units passed 93/93 and ESLint passed.

Browser verification used Chromium desktop emulation with synthetic gateway responses and pinned offline fonts. Physical phones, native WebViews, screen readers, operating-system text scaling and live Google Fonts delivery were not exercised.
