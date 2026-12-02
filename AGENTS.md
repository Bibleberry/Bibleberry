# Bibleberry — agent instructions

Bibleberry is a mobile-first biblical formation app: a React 19, TypeScript and Vite reader, a Sanity Studio in `studio/`, and a Cloudflare release gateway in `src/gateway/`. Aaron Waid owns the project and commissions work directly. Alexis Waid holds theological, editorial and visual authority.

**Before you start, read the [AI Development Protocol](docs/ai-development-protocol.md).** It is short and covers who decides, how commissions work, branches and PRs, verification, merging and safety. You do not need any other governance document. Older documents that mention Dev, Independent Review, Research, Librarian or codename gates are historical.

The essentials:

- Your commission defines the outcome. Within it, investigate, design, implement, integrate and fix related obstacles yourself, without asking at each step. Ask Aaron only for his decisions (protocol §1): product direction, merge and release, live-service writes, spending, secrets and settings.
- Branch from `main`, never push to `main`, and open a Ready PR that links its Issue. Aaron merges.
- Report only tests you actually ran. Record material findings in the PR. Never commit secrets, private manuscripts or reader data, because this repository is public.
- Never invent Scripture, teaching or approvals.

Where to look:

- **Code.** The active reader is `src/readerShell/` (start with its `README.md`). The legacy `src/App.tsx` shell is frozen. The R06 reader gets content only through the release gateway.
- **Product behavior.** The [approved reader specification](docs/product/2026-11-08-approved-reader-experience-and-month-screen.md) and the [CMS architecture](docs/architecture/content-management-and-publishing.md), as amended by the December 1 owner decisions on [#504](https://github.com/Bibleberry/Bibleberry/issues/504).
- **Where things stand.** [Current status](docs/project/current-status.md).
- **Commands.** See the [README](README.md#build-and-check): `npm ci`, `npm run build`, `npm run lint`, `npm run test:reader-shell`, `npx playwright test --config tests/readerShell/playwright.config.ts`. For the Studio: `cd studio && npm ci && npm run typecheck && npm run build`.
