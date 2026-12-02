# Bibleberry

> **Working on Bibleberry?** Start with [Current Status](docs/project/current-status.md). AI agents follow [`AGENTS.md`](AGENTS.md) and the [AI Development Protocol](docs/ai-development-protocol.md). Aaron's continuing AI collaborator is [Admin](docs/ai-operations/departments/general-administration.md), and its project memory is [Admin memory](docs/ai-operations/admin-memory.md).

A mobile-first biblical formation prototype built with React, TypeScript, Vite, and CSS. **Bibleberry is a temporary app-name placeholder.** Realigned is Alexis Waid’s podcast, and Spiritually Hungry is the business entity.

## Project handoff and development roadmap

**Knowledge navigation:** retrieve these sources as the task needs them, and check live GitHub state when acting on it.

1. [**Current Project Status**](docs/project/current-status.md): where the project stands, active work and next steps.
2. [**Single Product & Application Development Roadmap**](docs/product/application-development-roadmap.md): the **only authoritative implementation sequence**, organized into six dependency phases while preserving workstream IDs R01–R21 and R08A.
3. [**Approved Reader Experience**](docs/product/2026-11-08-approved-reader-experience-and-month-screen.md): product behavior for Hub, Month Screen, Shelf, Library, monthly discoveries, Scripture Cards, Finish and announcements.
4. [**CMS Content Management & Publishing Architecture**](docs/architecture/content-management-and-publishing.md): editorial schemas/workflows and all 80 November 9 decisions; its original Phase A–G planning outline does **not** supersede the canonical roadmap.
5. [**R08A-0 Technical Architecture (Revision 2)**](docs/architecture/r08a-0-monthly-publication-release-contract.md): documented month/series identity, local-day release contract, API payloads and six proposed implementation assignments, starting with consumer-first R08A-1.
6. [**AI Development Protocol**](docs/ai-development-protocol.md): who decides, commissions, branches and PRs, verification, merging and safety.

Dated documents (the [November 5 baseline](docs/project/status-history/2026-11-05.md), the R08A-0 proposal sequence, older handoffs) are historical. Accepted private staging proof: [R05 #62](https://github.com/Bibleberry/Bibleberry/issues/62) and [#63](https://github.com/Bibleberry/Bibleberry/issues/63).

## Run locally

The active reader is the **R06 shell** in [`src/readerShell/`](src/readerShell/README.md). Start it with one command:

```bash
npm ci
npm run dev:r06
```

Open http://localhost:3000/. `dev:r06` sets `VITE_ENABLE_R06_SHELL=true` and `VITE_ENABLE_RELEASE_GATEWAY_SOURCE=true`. A fresh browser profile shows the first-use Introduction. After that, Today, Library, Collections and More are available.

R06 loads published content only from the release gateway. It requests `/api/…` from the same origin by default, and the Vite dev server has no `/api`. With no gateway, Today reports "Today's teaching is unavailable", and the other content screens show their unavailable states. To load content, point the reader at a release gateway you are authorized to use. Its `ALLOWED_ORIGINS` must include `http://localhost:3000`:

```bash
VITE_RELEASE_GATEWAY_ORIGIN=https://<gateway-host> npm run dev:r06
```

The automated R06 browser suite runs the same entry against synthetic gateway fixtures and needs no network.

### Legacy prototype (frozen)

`npm run dev` without the flag starts the legacy prototype in `src/App.tsx`. That shell is bug-fix-only until its planned retirement (WP-11 in the [R06 audit](docs/project/r06-production-implementation-audit.md)). Land reader fixes and features in `src/readerShell/`. Its Developer Studio and Interactive Challenge Lab are testing tools. Ordinary production builds exclude them.

## Build and check

```bash
npm run build
npm run preview
```

```bash
npm run lint
```

```bash
npm run test:reader-shell
```

```bash
npx playwright test --config tests/readerShell/playwright.config.ts
```

`npm run lint` reports no findings; keep it clean. `npm run build` compiles TypeScript and builds the default bundle. Build the R06 bundle with `VITE_ENABLE_R06_SHELL=true npm run build`. The release preflight is in [R06 staging preflight](docs/release/r06-staging-preflight.md). The DOM inspector, which adds `code-path` attributes, runs only in the dev server and is absent from every `vite build`. The Sanity Studio is a separate workspace: `cd studio && npm ci && npm run typecheck && npm run build`. CI (`.github/workflows/`) runs these and the other suites on pull requests.

## Historical prototype documentation

The Version 3–4.1 change logs, the Interactive Challenge Lab notes, legacy content configuration and the earlier acceptance reports are in [Legacy prototype README material](docs/project/status-history/legacy-prototype-readme.md). They describe the frozen legacy shell and are kept for the record.
