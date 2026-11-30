# Umber Vale verification evidence

Measured November 29, 2026 on Linux x64, AMD EPYC 9V74 with a two-CPU container quota, Node 24.22.3, Vite 7.3.7 and Playwright Chromium 156.0.8078.4. The [reproduction instructions](README.md) describe the fixture snapshot, CPU/network shaping and measurement definitions. [Raw samples and CDP request timings](evidence.jsonl) include both the 390 px matrix and paired responsive runs.

## Exact build inputs

| Artifact | Accepted main | Candidate |
| --- | --- | --- |
| Application revision | `136cbbddc2fa148d452f9282667bde9d576d926f` | `d97120d1e76d5d47ceb847e7c06e60bbd6832b61` |
| R06 preflight artifact SHA-256 | `3ac2dd44c3569be775f4a80b7c848cfb86cbfa33080b0094c519790706f21b00` | `d8d177c17b2cdcbaf585e57105f7b7ed1cd31e7865950a8550f4ce1835da07f3` |

Both R06 artifacts came from `scripts/release/r06-preflight.mjs build`; the guest build assertions and local Wrangler dry-run passed. Both flag-off artifacts came from `tsc -b` and Vite production builds with `VITE_ENABLE_R06_SHELL=false` and `VITE_ENABLE_RELEASE_GATEWAY_SOURCE=false`. The candidate’s emitted HTML uses a same-origin module, the exact original Google Fonts URL, and no inline handler. `_headers` matched byte for byte within each build pair. All measured document responses carried the existing CSP, and no CSP violation or page error was observed.

## Five cold runs per cell at 390 CSS px

Each cell shows baseline → candidate, median [min–max]. The primary actions are **Open Today’s Reading** in R06 and **Continue** on the ordinary build’s welcome screen.

| Surface | Font response | FCP (ms) | Primary action (ms) | Startup CLS |
| --- | --- | ---: | ---: | ---: |
| R06 | available | 932 [880–956] → 908 [896–968] | 2980 [2850–3013] → 2955 [2895–3189] | 0.0713 [0.0712–0.0713] → 0.0713 [0.0712–0.0713] |
| R06 | delayed | 3584 [3532–3600] → 880 [868–904] | 8270 [8207–8339] → 2879 [2790–2886] | 0.0728 [0.0723–0.0728] → 0.0701 [0.0701–0.0701] |
| R06 | blocked | 904 [880–984] → 896 [876–968] | 2874 [2806–2966] → 2828 [2819–2889] | 0.0701 [0.0701–0.0701] → 0.0701 [0.0701–0.0701] |
| R06 | blocked-binaries | 900 [884–1136] → 920 [888–936] | 2894 [2829–3288] → 2936 [2866–2978] | 0.0701 [0.0701–0.0701] → 0.0701 [0.0701–0.0701] |
| Flag-off | available | 1496 [1480–1536] → 1504 [1488–1548] | 2497 [2480–2533] → 2505 [2452–2549] | 0.0321 [0.0321–0.0321] → 0.0321 [0.0321–0.0321] |
| Flag-off | delayed | 3832 [3816–3908] → 1484 [1448–1504] | 7172 [7140–7270] → 2483 [2452–2572] | 0.0321 [0.0321–0.0321] → 0.0321 [0.0321–0.0321] |
| Flag-off | blocked | 1500 [1468–1524] → 1504 [1472–1584] | 2499 [2467–2519] → 2514 [2477–2583] | 0.0000 [0.0000–0.0000] → 0.0000 [0.0000–0.0000] |
| Flag-off | blocked-binaries | 1508 [1488–1620] → 1516 [1504–1560] | 2514 [2487–2617] → 2510 [2502–2562] | 0.0000 [0.0000–0.0000] → 0.0000 [0.0000–0.0000] |

The delayed scenario improved both FCP and action availability in every pair. In every delayed candidate run the primary action was visible and enabled before the stylesheet response finished. Available and blocked results show much smaller differences, including some small regressions in blocked-binary timings. These are measurements under controlled local delays. Willow Circuit’s original measurements describe startup with external fonts deliberately blocked.

## Delayed request waterfall

Times are median milliseconds from navigation, baseline → candidate. The accepted stylesheet is discovered after the entry CSS download. The candidate discovers it from HTML while the app assets download. Binary requests still depend on the font stylesheet and on font use.

| Surface | Google CSS start | Google CSS completion | First requested font binary | R06 shell JS start |
| --- | ---: | ---: | ---: | ---: |
| R06 | 418 → 199 | 3429 → 3211 | 3569 → 3232 | 3541 → 847 |
| Flag-off | 530 → 197 | 3542 → 3206 | 3776 → 3228 | — |

## Typography, keyboard and reflow

Chromium loaded both families on the measured surfaces when the fixture was available and verified all six family/weight combinations after measuring startup. With CSS or binaries blocked, the expected serif and sans-serif fallback stacks rendered and the app remained usable. In each sample, Tab reached the primary action and Enter opened the corresponding teaching or next welcome step. At 320 and 768 CSS px, the heading and document fit within the viewport in the available, delayed and blocked cases.

The blocked 320 CSS-pixel screenshots show the fallback layout for [R06 Today](r06-blocked.png) and the [flag-off welcome screen](web-blocked.png).

### Paired responsive CLS observations

One baseline and one candidate run per cell. These are spot checks.

| Surface | Width | Available | Delayed | Blocked |
| --- | ---: | ---: | ---: | ---: |
| R06 | 320 | 0.0993 → 0.0993 | 0.0972 → 0.0858 | 0.0858 → 0.0858 |
| R06 | 768 | 0.2227 → 0.2227 | 0.2237 → 0.2111 | 0.2111 → 0.2111 |
| Flag-off | 320 | 0.0160 → 0.0160 | 0.0160 → 0.0160 | 0.0000 → 0.0000 |
| Flag-off | 768 | 0.0007 → 0.0007 | 0.0007 → 0.0007 | 0.0000 → 0.0000 |

R06 already shows a startup CLS above 0.2 at 768 CSS px with font CSS blocked on accepted main. The candidate reproduces that value. Development Management can route investigation of the pre-existing wide-viewport startup shift under the R21 performance work. The cause and any connection to the Quartz Ridge navigation issue remain undetermined.

## Additional checks and limits

- `npm run test:performance` passed all 19 tests after installing Playwright Chromium. The first run could not launch the missing managed browser.
- `npm run test:reader-shell` passed all 13 test files. `npm run lint` passed.
- The gated compatibility smoke passed on Chromium for both builds. Firefox failed to create a browser page on this host, including a retry with writable XDG directories. Playwright WebKit lacked required host libraries.
- Cold-start results cover one throttled desktop Chromium profile. Warm-cache timing, production CDN timing, Android System WebView and iOS WKWebView font timing, and physical-device budgets remain unverified. The ordinary build keeps the relative asset paths used by Capacitor.
- Replay the comparison after the startup changes in #411 and #412 are integrated.
