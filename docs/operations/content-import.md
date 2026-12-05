# Content import runbook (staging)

How prepared ministry teaching gets into the staging dataset and onto a reader screen. The command and package reference is [`scripts/contentImport/README.md`](../../scripts/contentImport/README.md).

Boundaries:

- Staging writes and any deployment each need the owner's separate authorization.
- Production is out of scope.
- Keep packages and tokens out of this repository.

## 1. Prepare the package (private, outside the repository)

Convert the prepared month into one package directory, for example `~/Projects/Bibleberry-Content/2026-12-worship/package/`. The conversion can be done by hand, by an AI assistant or by a script.

- One `monthlyPublication` (`month-YYYY-MM`, `releaseContractVersion: 2`, `publicationStatus: "scheduled"`) with preview and Welcome introduction screens and one `scheduled` slot per teaching day. Days without teaching are omitted or marked `break`.
- One `challenge` per teaching day with `releasePolicy: "monthly"`, a stable `_id` and slug chosen once, such as `gh-2026-12-01` / `2026-12-01-<title-words>`, and the manuscript's screens built from the supported blocks.
- Scripture as `translation: "WEBP"`, `textStatus: "provided"` and the exact quotation in `passage`. No rights flag is needed.
- Optional: a cover image under `assets/`, a `challengeSeries`, a `monthlyPreview` News article (`news-preview-YYYY-MM`). Cards and artwork can come later.
- Never reuse an ID for different teaching. Stay out of the January 2027 rehearsal month and its IDs.

## 2. Check offline

```sh
node --experimental-strip-types scripts/contentImport/cli.ts check ~/Projects/Bibleberry-Content/2026-12-worship/package
```

Fix every reported problem. The month is ready when the preview shows the expected number of available Challenges after release and no problems. To see the reader's view at a given moment, add `--at 2026-12-10T12:00:00Z`.

## 3. Plan and apply to staging (needs owner authorization)

Use a Sanity token with write access to project `80016lrq`, dataset `staging`. Supply it only through the environment:

```sh
read -s -p "SANITY_WRITE_TOKEN: " SANITY_WRITE_TOKEN; echo; export SANITY_WRITE_TOKEN
node --experimental-strip-types scripts/contentImport/cli.ts apply ~/Projects/Bibleberry-Content/2026-12-worship/package
```

Review the plan. Every document should be `create` on the first run. Anything `blocked` must be resolved first; the plan says why. Then write exactly that plan:

```sh
node --experimental-strip-types scripts/contentImport/cli.ts apply ~/Projects/Bibleberry-Content/2026-12-worship/package --confirm <digest from the plan>
```

The command reports how many documents were written and that the readback matched. Run `apply` again without `--confirm` at any time; an imported, unchanged package shows every document as `unchanged`.

**Corrections.** Edit the package and run `apply` again. Documents this package wrote and nobody edited are updated in place. If a document was edited in Studio after import, the plan blocks it. Either carry the edit back into the package, or make the change only in Studio and stop managing that document through the package.

**Removal.** `remove PACKAGE_DIR` lists what the package owns. Add `--confirm <digest>` to delete those documents. Images stay.

## 4. Read it in the app

The reader receives content only through the release gateway. Embedded passage text without a rights flag needs a gateway that includes the Golden Harvest change, so the deployed staging Worker must run this revision or later. Redeploying it is a separately authorized step (see #334). Until then, run the same gateway locally against staging:

```sh
VITE_ENABLE_R06_SHELL=true VITE_ENABLE_RELEASE_GATEWAY_SOURCE=true npm run build
read -s -p "SANITY_READ_TOKEN (staging Viewer): " token; echo
(umask 077; printf 'SANITY_READ_TOKEN=%s\n' "$token" > .dev.vars); unset token
npx wrangler dev --config wrangler.staging.jsonc
```

Open `http://localhost:8787`. `.dev.vars` is git-ignored; delete it when finished. The local Worker serves the built reader and `/api/*` from the staging dataset with the published perspective, the same code path as the deployed Worker.

For live-reloading reader work, keep `wrangler dev` running and start Vite against it instead:

```sh
VITE_RELEASE_GATEWAY_ORIGIN=http://localhost:8787 npm run dev:r06
```

Then open `http://localhost:3000`, which is already an allowed gateway origin.

In a populated session, Today shows the current teaching. The month screen lists every released Challenge, so readers can read ahead and finish several on one day. Breaks show as days without teaching. Draft, held, withdrawn or not-yet-opened content stays hidden.

For an evergreen Foundation package, confirm that `check` reports the expected `foundation …: delivered` line. After staging import and the local Worker or authorized staging deployment is running, open **Library → Foundations**. The overview should list each released reading in `sortOrder`; the first reading is the default action, while an unfinished local reading offers **Resume Reading** at its saved screen. Held, draft, withdrawn or malformed Foundation documents remain inaccessible. Keep the content package outside this repository and perform no staging write without owner authorization.
