# Umber Vale font delivery comparison

[Issue #421](https://github.com/Bibleberry/Bibleberry/issues/421) compares the Google Fonts CSS import on accepted main with a screen-nonblocking stylesheet discovered in HTML. The Google Fonts URL, six weight selections, `display=swap`, CSS font stacks, and existing security headers are identical in both builds.

[Measured results](results.md) include the paired startup comparison, waterfalls, responsive checks and blocked-font screenshots.

## Reproduce

Use Linux x64, Node 24, the locked dependencies, and Playwright Chromium. First prepare production artifacts in separate checkouts so that each browser run loads the actual output of its revision:

```sh
baseline=136cbbddc2fa148d452f9282667bde9d576d926f
candidate=$(git rev-parse HEAD)
scratch=$(mktemp -d)
git worktree add --detach "$scratch/base" "$baseline"
npm ci --cache "$scratch/npm"
export PLAYWRIGHT_BROWSERS_PATH="$scratch/browsers"
npx playwright install chromium
node scripts/release/r06-preflight.mjs build "$baseline" "$scratch/base-r06" "$scratch/npm"
node scripts/release/r06-preflight.mjs build "$candidate" "$scratch/candidate-r06" "$scratch/npm"
(cd "$scratch/base" && npm ci --cache "$scratch/npm" &&
  VITE_ENABLE_R06_SHELL=false VITE_ENABLE_RELEASE_GATEWAY_SOURCE=false npm run build)
VITE_ENABLE_R06_SHELL=false VITE_ENABLE_RELEASE_GATEWAY_SOURCE=false npm run build
```

The preflight runs Wrangler in dry-run mode. Use clean checkouts with no local Vite environment overrides. The ordinary flag-off artifact uses Vite’s relative asset paths, which are also used by Capacitor.

Supply a local fixture directory containing the saved Google CSS as `google.css` and the referenced WOFF2 files by basename. This one-time acquisition step is separate from browser testing. The checksums record the exact files used to produce the evidence:

```sh
fixture="$scratch/fixtures"
mkdir "$fixture"
curl -fsSL -A 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36' \
  'https://fonts.googleapis.com/css2?family=Lora:wght@400;500;600&family=Poppins:wght@400;500;600&display=swap' \
  -o "$fixture/google.css"
rg -o 'https://fonts.gstatic.com/[^)]+' "$fixture/google.css" | sort -u |
  while IFS= read -r url; do curl -fsSL "$url" -o "$fixture/${url##*/}" || exit; done
checksum_file="$PWD/tests/fontDelivery/fixture.sha256"
(cd "$fixture" && sha256sum -c "$checksum_file")
```

If the provider changes the files, report the fixture revision as a new comparison. The test consumes local responses exclusively, and fixture files stay out of application builds.

```sh
node tests/fontDelivery/measure.mjs \
  "$scratch/base-r06/dist" "$scratch/candidate-r06/dist" \
  "$scratch/base/dist" dist "$fixture" > "$scratch/font-delivery.jsonl"
```

The runner uses the existing R06 production server, synthetic gateway payloads and guest seed. The flag-off case starts on the first-run welcome screen. Each sample uses a fresh context at 390 × 844, DPR 1, 4× CPU throttling, 150 ms CDP latency and 200/96 KiB/s down/up. Baseline and candidate order alternates. Set `FONT_RUNS=0` for the paired 320 and 768 CSS-pixel checks alone. Set `FONT_SCREENSHOTS_DIR` to save screenshots of the 320 CSS-pixel states.

The stylesheet and font-binary responses are intercepted at their original URLs and fulfilled from disk. Available delay is 25 ms for each response. Delayed is 3,000 ms for the stylesheet and 650 ms for each binary. The blocked case aborts every font request. The blocked-binaries case serves the stylesheet then aborts the binaries. Route interception disables HTTP caching for this cold-load study. The results describe controlled fixture delays and local app throughput.

FCP uses Chromium's paint observer. Primary-action availability uses the first animation frame that observes a visible, enabled action. The test then separately confirms keyboard activation reaches the expected content. Startup CLS is the largest layout-shift session window before input, captured through font settlement. Explicit checks for each of the six face/weight combinations run afterward and are excluded from the waterfall and CLS. Wire bytes for intercepted fixture responses are CDP bookkeeping and are unsuitable for transfer-size claims.

Willow Circuit’s [R06 release baseline](../../docs/testing/r21-r06-release-performance-baseline.md) deliberately blocked external fonts. Its timings measure the app in that condition. The available and delayed results here are a different local experiment.

To verify stylesheet activation on another Playwright engine, install its browser and run the gated smoke test. It checks that the app exposes its primary action while the Google CSS response is held and that both faces can load after release.

```sh
npx playwright install firefox
node tests/fontDelivery/compatibility.mjs firefox \
  "$scratch/candidate-r06/dist" dist "$fixture"
```
