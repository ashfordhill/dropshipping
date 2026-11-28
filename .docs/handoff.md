# Curated Dropship Storefront — Relay Handoff Ledger

Append-only. Never rewrite or delete an earlier entry; add a correction entry instead. One entry per slice attempt, in chronological order. Each slice commits when it is done; the user reviews after the whole relay.

Rules: `.docs/BUILD_PLAN.md` (Section 4), `.cursor/rules/storefront-relay.mdc`, and `.cursor/rules/public-repo-hygiene.mdc`. Contract: `.docs/GOAL.md`.

Entries never contain the real brand name, domain, supplier details, costs, customer data, or secrets. Use the demo brands and placeholders.

## Entry template

Copy this block to the end of the file and fill every field. Keep the headings; use `n/a` rather than deleting a field.

```markdown
## Slice NN — <title> — <YYYY-MM-DD>

- Starting commit: `<hash>` (<subject>)
- Working tree at start: clean | <describe>
- GOAL clauses addressed: <IDs, e.g. BT-01, BT-02, CT-03>
- Library research and decisions: <what was checked, what was chosen, why>
- Files changed: <paths, grouped>
- Behavior implemented: <what a user can now do / what changed>
- Tests and exact results:
  - `npm run build` — <pass/fail, summary line>
  - `npm run test:unit` — <pass/fail, counts per Vitest project>
  - `npm run leak-check` — <pass/fail>
  - `npm run test:e2e` — <pass/fail, counts> | not run (no browser flow affected)
- Evidence: `.docs/evidence/NN-<slug>/<file>.png` — <what it shows> (one line per screenshot; demo brands only)
- Earlier-slice defects fixed: none | <what, why it blocked this slice>
- Known limitations / follow-ups: none | <item — target Slice NN>
- Status: COMPLETE
- Commit: `feat(slice-NN): <short title>`
```

The finishing agent commits that entry in the same slice commit (do not wait for review; do not add a second commit just to store `git log -1`'s hash). The next agent matches HEAD to this `Commit:` subject.

Corrections in the same chat before the next slice starts get their own short entry, then a new commit:

```markdown
## Slice NN — correction <k> — <YYYY-MM-DD>

- Requested: <what the user asked to change>
- Changed: <files / behavior>
- Tests and exact results: <as above>
- Status: COMPLETE
- Commit: `feat(slice-NN): <short title>`
```

---

## Ledger

## Slice 00 — baseline — 2026-10-26

- Starting commit: `f2daa49` (Initial commit)
- Working tree at start: `README.md` modified (embeds `.docs/image.png`). Untracked: both rules in `.cursor/rules/`; the four contract files, `image.png`, and both Excalidraw files in `.docs/`; `.github/workflows/render-excalidraw.yml`; `.gitignore`; `.gitattributes`. `private/` present and ignored. Matches BUILD_PLAN Section 0.
- GOAL clauses addressed: P-02 (the baseline tracks no real brand data and `private/` stays ignored) and CP-05 groundwork (`.gitignore` covers `.dev.vars`). No product behavior.
- Library research and decisions: n/a (no code or dependencies)
- Files changed:
  - Contract: `.docs/GOAL.md`, `.docs/BUILD_PLAN.md`, `.docs/handoff.md` (this entry), `.docs/BUSINESS_NOTES.md`
  - Rules: `.cursor/rules/storefront-relay.mdc`, `.cursor/rules/public-repo-hygiene.mdc`
  - Diagrams: `.docs/image.png`, `.docs/direct-dropship.excalidraw`, `.docs/middleman-amazon-warehouse.excalidraw`
  - Repo: `README.md`, `.github/workflows/render-excalidraw.yml`, `.gitignore`, `.gitattributes`
- Behavior implemented: the approved plan, frozen goal, relay rules, and diagrams are committed as the relay baseline. No application code.
- Tests and exact results:
  - `npm run build` — not run (no `package.json` until Slice 1)
  - `npm run test:unit` — not run (no `package.json` until Slice 1)
  - `npm run leak-check` — not available until Slice 1. The manual check from `public-repo-hygiene.mdc` ran on all 13 committed files: the string grep and the sha256 grep both printed nothing (grep exit 1). `grep -I` skips binaries, so `.docs/image.png` and the four PNGs embedded in the Excalidraw files (two China maps, a US map, and Amazon's logo) were checked by eye for store branding, and the embedded PNGs by hash; nothing matched.
  - `npm run test:e2e` — not run (no browser flow affected)
  - Baseline checks: branch `main`; every Section 4 required file present; `git check-ignore -q private/` exit 0; `GOAL.md` clauses identical to BUILD_PLAN Section 3; no CRLF in tracked text files; Node 24.21.0 and npm 11.19.0; no global Wrangler or Stripe CLI.
- Evidence: n/a (Slice 0 has no screenshots)
- Earlier-slice defects fixed: none
- Known limitations / follow-ups:
  - `npm run leak-check`, `scripts/leak-check.mjs`, and the `.githooks/` pre-commit hook (AD-05) — Slice 1
  - `render-excalidraw.yml` commits rendered SVGs back to `origin/main` whenever `.excalidraw` files are pushed, so pulling after a push during the relay moves HEAD past the commit below — note for the user, not a slice task
- Status: COMPLETE
- Commit: `chore: establish storefront baseline`

## Slice 01 — scaffold and test harness — 2026-10-26

- Starting commit: `3b2dec1` (`chore: establish storefront baseline`)
- Working tree at start: clean
- GOAL clauses addressed: AQ-01 (build, three Vitest projects, worker tests inside workerd, Playwright), AD-03 (no routes, `workers_dev` and preview URLs off, `keep_vars`), AD-04 (CI builds and tests only), AD-05 (leak check and pre-commit hook), P-04 (axe WCAG 2.2 AA on the mounted shell)
- Library research and decisions:
  - Cloudflare's React SPA guide (Vite plugin 1.65.0, Wrangler 4.153.0): one Worker serves the client build, `assets.not_found_handling` is `single-page-application`, and `/api/*` is `run_worker_first`. Vite 8.3.5 and `@vitejs/plugin-react` 6.1.2. Client and worker source maps are off.
  - Email Sending's Workers API (updated 2026-10-21) uses a `send_email` binding named `EMAIL`. D1 binding `DB`, R2 binding `MEDIA`, workflow binding `ORDER_WORKFLOW` with class `OrderWorkflow`. The D1 id is a placeholder. `wrangler deploy --dry-run` uses the Vite build's `dist/worker/wrangler.json`.
  - `@cloudflare/vitest-plugin` 1.4.8 accepts Vitest `^4.1` or `^5`. The plan and the current Workers test guide name Vitest 4.1, so the suite is Vitest 4.1.12 with three projects (client jsdom, worker workerd, shared Node).
  - MUI 9.5.0 with Emotion, React 19.3.1, on the default theme. Hono 4.13.14. Drizzle ORM 0.45.4 and drizzle-kit 0.31.11 write a flat SQL file Wrangler can apply. TypeScript 7.0.2. Playwright 1.64.1 and `@axe-core/playwright` 4.14.0.
  - npm 11 blocks dependency install scripts unless `allowScripts` lists them. `esbuild` and `workerd` are approved so CI can install their binaries.
  - React Router, TanStack Query, Zustand, Stripe, Zod, yaml, MSW, Fontsource, React Email, and react-admin stay out until the slices that use them.
- Files changed:
  - Tooling: `package.json`, `package-lock.json`, `tsconfig.app.json`, `tsconfig.worker.json`, `tsconfig.node.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `wrangler.jsonc`, `worker-configuration.d.ts`, `drizzle.config.ts`, `.github/workflows/ci.yml`, `.githooks/pre-commit`, `scripts/leak-check.mjs`, `scripts/leak-check.test.ts`
  - App: `index.html`, `public/favicon.svg`, `src/client/storefront/*`, `src/client/test/setup.ts`, `src/worker/index.ts`, `src/worker/index.test.ts`, `src/worker/workflows/order-workflow.ts`, `src/shared/health.ts`, `src/shared/health.test.ts`, `src/shared/wrangler-config.test.ts`, `src/db/schema.ts`, `src/db/client.ts`, `src/db/migrations.test.ts`, `migrations/0000_baseline.sql`, `migrations/meta/_journal.json`, `migrations/meta/0000_snapshot.json`, `e2e/smoke.spec.ts`
  - Evidence and this entry: `.docs/evidence/01-scaffold/390x844.png`, `.docs/evidence/01-scaffold/1440x900.png`, `.docs/handoff.md`
- Behavior implemented: `npm run dev` and `npm run preview` serve a storefront shell that reports whether `GET /api/health` is up. Unknown pages fall back to that shell. `npm run db:migrate:local` applies the baseline migration. `npm run leak-check` and `.githooks/pre-commit` scan tracked and untracked files against the private denylist and print only file names. CI builds and tests, and does not deploy.
- Tests and exact results:
  - `npm run build` — pass. Client `dist/client/assets/index-BV8VR7py.js` 317.36 kB, gzip 102.07 kB. Worker `dist/worker/index.js` 56.28 kB, gzip 15.57 kB. No `.map` files.
  - `npm run test:unit -- --reporter=verbose` — pass, 6 files, 13 tests. client 1, worker 4 (inside workerd), shared 8.
  - `npm run leak-check` — pass, no output (the denylist is present and nothing matched). `.githooks/pre-commit` exit 0.
  - `npm run test:e2e` — pass, 2 tests (mobile 390x844 and desktop 1440x900), both including the WCAG 2.2 AA axe check.
  - `npx wrangler deploy --dry-run` — pass. Bindings: `ORDER_WORKFLOW`, `EMAIL`, `DB`, `MEDIA`. No upload.
  - `npm run db:migrate:local` — first run applied `0000_baseline.sql`; the run after that reported no migrations to apply.
- Evidence:
  - `.docs/evidence/01-scaffold/390x844.png` — phone view of the shell, heading "Storefront", API status responding
  - `.docs/evidence/01-scaffold/1440x900.png` — the same shell at desktop width
- Earlier-slice defects fixed: none
- Known limitations / follow-ups:
  - `core.hooksPath` is not set, because that changes git config. The hook runs when Git uses `.githooks` — note for the user, not a slice task
  - `OrderWorkflow.run` is empty so the binding has a class. Order steps — Slice 5
  - The D1 database id is a placeholder. Real database, preview, and production — Slice 7
  - Storefront initial JavaScript is 102.07 kB gzipped today. Recheck the 250 kB budget as the shell grows — Slice 11
  - Brand kit, catalog, checkout, and admin — Slices 2–6
- Status: COMPLETE
- Commit: `feat(slice-01): scaffold and test harness`

## Amendment — AQ-03 — 2026-11-22

- New clause, appended under Amendments in `.docs/GOAL.md`: AQ-03 — The Worker reads the base URL of every outside HTTP service it calls (the Stripe API, each vendor API, the operator notification webhook) from configuration, defaulting to the real service, so a test can point it at a stand-in server. — approved by user
- Relay note: later slices are started by a coordinator, not a Cursor chat. Each slice's builder is given its slice number and starting commit by the coordinator.

## Slice 02 — brand kit and storefront shell — 2026-11-22

- Starting commit: `d29b9b232c434712c070f63aae79094c2ceb031f` (`docs: add AQ-03 and coordinated relay note`; Slice 1 is `feat(slice-01): scaffold and test harness`)
- Working tree at start: clean
- GOAL clauses addressed: P-01, P-02, P-03 (390 px and 1440 px checked; 360 px layout is the same single column), P-04 (axe WCAG 2.2 AA on home and policy pages in both brands), P-05 (client 181.75 kB gzipped), BT-01, BT-02, BT-03, BT-04 (title, description, Open Graph and Twitter tags, and favicon follow the brand; checkout branding fields exist in `BrandConfig`, used in Slice 4; emails in Slice 5), BT-05
- Library research and decisions:
  - Added two runtime dependencies from the approved list in BUILD_PLAN Section 2: `zod` 4.6.7 and `react-router` 7.18.6 (v7 ships `BrowserRouter` and `Routes` from `react-router`).
  - Node 24 strips TypeScript types natively, so `scripts/brand-push.mjs` imports the same Zod schema the Worker uses (`src/shared/brand/schema.ts`). That needed `allowImportingTsExtensions` and `.ts` suffixes on imports inside `src/shared/brand`.
  - The Worker now handles every request (`run_worker_first: ["/*", "!/assets/*"]`, `ASSETS` binding) and runs `HTMLRewriter` over HTML responses. Hashed `/assets/*` files still skip the Worker.
  - Brand lookup is a Drizzle query over `json_each(brands.hostnames)`, cached in the isolate for 60 s (at most 200 entries).
  - Not added, to avoid unapproved or unnecessary dependencies: `@mui/icons-material` (two inline SVG icons instead), `@testing-library/user-event` (`fireEvent` instead), Fontsource (brands name system font stacks; see limitations), a markdown library (a 40-line renderer that builds React elements, never HTML).
  - `wrangler types` regenerated `worker-configuration.d.ts` for the new `ASSETS` binding and `APP_ENV` variable.
- Files changed:
  - Contract and evidence: `.docs/handoff.md`, `.docs/evidence/02-brand-kit/*.png`
  - Shared: `src/shared/brand/{schema,color,neutral}.ts` and tests `schema.test.ts`, `color.test.ts`, `fixtures.test.ts`
  - Database: `src/db/schema.ts` (`brands` table), `migrations/0001_brands.sql`, `migrations/meta/0001_snapshot.json`, `migrations/meta/_journal.json`
  - Worker: `src/worker/index.ts`, `src/worker/brand/{resolve,inline}.ts`, `src/worker/media.ts`, tests `src/worker/brand/brand.test.ts` and `src/worker/index.test.ts`, `src/worker/test/raw.d.ts`
  - Client: `src/client/brand/{BrandContext,presets,theme,sections,markdown}.tsx|ts` and `brand.test.tsx`; `src/client/storefront/{App,Layout,main,icons,usePageTitle}.tsx|ts`, `pages/{Home,Policy,Simple}.tsx`, `App.test.tsx`; `src/client/test/{setup,brands}.ts`; removed `src/client/storefront/theme.ts`
  - Fixtures and scripts: `fixtures/brands/{demo,demo-alt}/{brand.json,logo.svg,favicon.svg}`, `scripts/brand-push.mjs`, `scripts/brand-push.test.ts`, `scripts/generate-demo-logos.mjs`
  - Config: `wrangler.jsonc`, `worker-configuration.d.ts`, `package.json`, `package-lock.json`, `playwright.config.ts`, `tsconfig.{app,worker,node}.json`
  - End-to-end: `e2e/smoke.spec.ts`, `e2e/brands.spec.ts`, `e2e/evidence.spec.ts` (screenshots only when `EVIDENCE=1`)
- Behavior implemented:
  - `BrandConfig` (Zod) covers name, hostnames, order prefix, layout preset, theme tokens (palette, fonts, corner radius), typed home sections, policy markdown, checkout branding, markets, statement-descriptor suffix and social links. Hex colors, font stacks, hostnames, file names and links are pattern-checked, and the palette must meet 4.5:1 contrast, so a brand cannot inject markup or ship unreadable text.
  - The `brands` table stores the config JSON and a hostnames array. The Worker looks up the brand by hostname, or by `?brand=<slug>` only when `APP_ENV` is `development` or `test`, and inlines the brand into the HTML: title, description, Open Graph and Twitter tags, favicon, a first-paint style block, `data-brand`, and the validated JSON the client reads before rendering. Invalid or missing data, or a database error, logs an error and serves the neutral theme with a 200.
  - `createBrandTheme(brand)` builds an MUI theme with CSS variables. Two presets, `playful` and `clean`, pick header alignment, hero style, section spacing, tile columns, card variant and heading weight. Sections (hero, collection grid, product grid, story, trust badges, newsletter) render through a typed registry.
  - Header (logo or name, search, cart), footer (policy links, social links, note), and five policy pages rendered from brand markdown. Skip link, landmarks, one h1 per page, and page titles that follow the brand.
  - `GET /api/media/brands/:slug/:file` serves logo and favicon from R2 with caching and a locked-down CSP for SVGs.
  - `npm run brand:push -- <dir> [--local|--remote] [--dry-run]` validates a pack and upserts the D1 row and R2 assets (default local). `npm run db:seed:local` pushes both demo brands; the Playwright web server now migrates and seeds before it builds.
  - Demo brands `demo` (Sunny Demo Co., `playful`, `demo.localhost`) and `demo-alt` (Slate Demo Studio, `clean`, `demo-alt.localhost`), with logos generated by `scripts/generate-demo-logos.mjs`.
  - The Slice 1 health-status placeholder was removed from the storefront, since the shell replaced it. `/api/health` is unchanged and still tested.
- Tests and exact results:
  - `npm run build` — pass. Client `dist/client/assets/index-CzjG-ZRu.js` 582.24 kB, gzip 181.75 kB (budget 250 kB). Worker `dist/worker/index.js` 376.04 kB, gzip 85.85 kB. Vite warns about a chunk over 500 kB uncompressed; the budget is on gzip.
  - `npm run test:unit` — pass, 12 files, 73 tests. client 14, worker 21 (inside workerd), shared 38.
  - `npm run leak-check` — pass; it printed "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 24 passed, 8 skipped (the evidence capture, which runs only with `EVIDENCE=1`). Mobile 390x844 and desktop 1440x900, both brands: home, policy pages, axe WCAG 2.2 AA, logo loaded from R2, favicon and Open Graph tags, first paint branded with all scripts blocked, `?brand=` override, and neutral fallback on an unknown host.
  - `npx wrangler deploy --dry-run` — pass. Bindings: `ORDER_WORKFLOW`, `EMAIL`, `DB`, `MEDIA`, `ASSETS`, `APP_ENV`. No upload.
- Evidence (demo brands only; mobile files are full-page captures at a 390 px wide viewport):
  - `.docs/evidence/02-brand-kit/demo-home-390x844.png`, `demo-home-1440x900.png` — Sunny Demo Co. home (`playful`: centered hero, rounded raised cards, warm palette)
  - `.docs/evidence/02-brand-kit/demo-alt-home-390x844.png`, `demo-alt-home-1440x900.png` — Slate Demo Studio home (`clean`: left-aligned hero, outlined cards, serif headings)
  - `.docs/evidence/02-brand-kit/demo-returns-390x844.png`, `demo-returns-1440x900.png`, `demo-alt-returns-390x844.png`, `demo-alt-returns-1440x900.png` — the same Returns policy page in both brands
- Earlier-slice defects fixed: none. Two Slice 1 files changed by design: `e2e/smoke.spec.ts` and `src/client/storefront/App.test.tsx` now test the shell instead of the health placeholder, and the worker test that expected `/` to return 404 now checks that page requests go to the asset binding.
- Known limitations / follow-ups:
  - `wrangler.jsonc` sets `APP_ENV` to `development` at top level so local runs and tests allow `?brand=`. The `production` environment must set `APP_ENV` to `production` (the override is off for any other value, but a deploy from the top level would leave it on) — Slice 7
  - Brands use system font stacks; Fontsource fonts can be added if the user approves them for the stack check in BUILD_PLAN Section 2 — Slice 11 or earlier on request
  - Collection tiles are not links and the product grid shows its empty message until the catalog exists; search and cart are placeholder pages; unknown routes show a basic "Page not found" — Slices 3 and 4
  - The newsletter form sends nothing and says so; real sign-up and a consent gate — Slice 11
  - Policy pages hold placeholder text — Slice 11
  - The media route serves brand assets only; product images and the R2 media route's wider caching — Slice 3
  - `checkout.fontFamily` lists only `default`, `inter`, `lato`; confirm the values Stripe accepts for `branding_settings` — Slice 4
  - Logos are SVG. Open Graph crawlers ignore SVG, so share images wait for product images — Slice 3
  - `?brand=` is per page load; it is not remembered across a full reload (use the hostnames `demo.localhost` and `demo-alt.localhost` for multi-page checks)
  - `npm run dev` needs `npm run db:migrate:local && npm run db:seed:local` once to show the demo brands
- Status: COMPLETE
- Commit: `feat(slice-02): brand kit and storefront shell`

## Slice 02 — correction 1 — 2026-11-22

- Requested: two review items.
  1. BT-02: a production build and deploy must ignore `?brand=`. `wrangler.jsonc` set `APP_ENV` to `development` at top level, and `npm run build` wrote that into `dist/worker/wrangler.json`, which `wrangler deploy` uses.
  2. Evidence: screenshots must show a 390x844 or 1440x900 viewport. `e2e/evidence.spec.ts` took full-page captures at a device scale factor of 2.75.
- Changed:
  1. `wrangler.jsonc` now sets `"vars": { "APP_ENV": "production" }`, so anything built or deployed from it is production. Local runs opt in explicitly: `vite.config.ts` sets `development` for the dev server (and honors an `APP_ENV` environment variable for builds), `playwright.config.ts` passes `APP_ENV=development` to its local build, and `vitest.config.ts` binds `APP_ENV` to `test` for the worker project. `worker-configuration.d.ts` was regenerated. `src/shared/wrangler-config.test.ts` gained a test that the config default is `production`. This replaces the Slice 02 follow-up that left the fix to Slice 7; Slice 7 still adds the `preview` and `production` environments.
  2. `e2e/evidence.spec.ts` now sets `deviceScaleFactor: 1` and `fullPage: false`. All eight PNGs in `.docs/evidence/02-brand-kit/` were regenerated and are exactly 390x844 or 1440x900 (436 KB in total). File names are unchanged.
- Tests and exact results:
  - `npm run build` — pass. `grep -o '"APP_ENV":"[a-z]*"' dist/worker/wrangler.json` after a plain build prints `"APP_ENV":"production"`. A preview of that production build served `/?brand=demo-alt` with `data-brand="neutral"`.
  - `npm run test:unit` — pass, 12 files, 74 tests. client 14, worker 21, shared 39.
  - `npm run leak-check` — pass; skipped notice because `private/denylist.txt` is absent.
  - `npm run test:e2e` — pass, 24 passed, 8 skipped (the evidence capture, which runs only with `EVIDENCE=1`).
- Status: COMPLETE
- Commit: `fix(slice-02): production-safe APP_ENV default and viewport-sized evidence`

## Slice 03 — catalog — 2026-11-22

- Starting commit: `dced957d6862166131a93ab1b0b954b30d87734b` (`fix(slice-02): production-safe APP_ENV default and viewport-sized evidence`)
- Working tree at start: clean
- GOAL clauses addressed: CT-01 (variants, R2 images, collections, per-brand visibility, draft/live/retired), CT-02 (integer cents plus currency; the server sends prices and the client only formats), CT-03 (`canPublish()` and its enforcement), CT-04 (delivery window from the shipping profile), CT-05 (title, description, Open Graph and Twitter tags and Product JSON-LD in raw product and collection HTML), BT-04 (page meta follows the active brand), P-03 (390 px and 1440 px checked, no horizontal scroll), P-04 (axe WCAG 2.2 AA on collection, product, search and 404 pages in both brands), P-05 (client 191.49 kB gzipped), AQ-01
- Library research and decisions:
  - No new dependency. `@tanstack/react-query` is on the approved list, but its install was blocked in this session, so the catalog pages use a 30-line `useAsync` hook and typed `fetch` wrappers instead. Hono's typed RPC client is also not used: the client tsconfig does not include Worker types, so the response shapes live in `src/shared/catalog/types.ts` and both sides import them. Either can be swapped in later without changing the API.
  - Product pictures are generated PNGs (`scripts/generate-demo-product-images.mjs`, `node:zlib` only), not SVG, because Open Graph crawlers ignore SVG. That removes the Slice 2 limitation about share images for products.
  - `canPublish(compliance)` takes a nullable input and returns `{ ok: true }` or a list of blockers (`missing_field`, `invalid_field`, `cpc_required`, `plant_material`). "For ages 12 and under" is read as age grade (youngest recommended age) of 12 or less, so it needs `cpcFile`. `cpcFile` is required only then. Every other compliance field is always required; HS code must be 6 to 10 digits and the origin a two-letter code.
  - Delivery window is calendar days: handling plus transit, earliest and latest, from the request date. Shipping profile days are set per profile row.
  - `HTMLRewriter` handles page meta: `injectBrand` takes an optional page meta that replaces the brand's generic title and description and adds canonical, `og:url`, `og:image`, `twitter:image` and `application/ld+json` (script-safe JSON). Collection pages carry a `CollectionPage` whose `ItemList` entries are `Product` objects.
- Files changed:
  - Shared: `src/shared/money.ts`, `src/shared/compliance/index.ts`, `src/shared/catalog/{types,delivery,fixtures}.ts` and tests `money.test.ts`, `compliance/compliance.test.ts`, `catalog/delivery.test.ts`
  - Database: `src/db/schema.ts` (`shipping_profiles`, `products`, `variants`, `product_images`, `collections`, `product_collections`, `brand_products`), `migrations/0002_catalog.sql`, `migrations/meta/0002_snapshot.json`, `migrations/meta/_journal.json`
  - Worker: `src/worker/catalog/repository.ts`, `src/worker/api/catalog.ts`, `src/worker/seo/{pages,jsonld,feeds}.ts`, `src/worker/brand/inline.ts`, `src/worker/media.ts`, `src/worker/index.ts`, test `src/worker/catalog/catalog.test.ts`, `src/worker/index.test.ts`
  - Client: `src/client/catalog/{api,useAsync,ProductTiles}.ts|tsx` and `catalog.test.tsx`, `src/client/storefront/pages/{Collection,Product,Search,Simple}.tsx`, `src/client/storefront/App.tsx` and `App.test.tsx`, `src/client/brand/sections.tsx`
  - Fixtures and scripts: `fixtures/products/{products,collections,shipping-profiles}.json`, `fixtures/products/images/*.png` (19), `fixtures/brands/{demo,demo-alt}/brand.json` (a featured product grid), `scripts/catalog-seed.mjs`, `scripts/catalog-seed.test.ts`, `scripts/generate-demo-product-images.mjs`, `package.json`
  - End-to-end and evidence: `e2e/catalog.spec.ts`, `e2e/evidence.spec.ts`, `.docs/evidence/03-catalog/*.png`, `.docs/handoff.md`
- Behavior implemented:
  - 13 made-up demo products (11 live, one draft children's kit with no CPC, one retired) in 7 collections, with 2 shipping profiles. Visibility differs by brand: `demo` shows 9 live products and `demo-alt` shows 8.
  - Catalog API under `/api/catalog` (`products/:slug`, `products?slugs=`, `collections/:slug`, `search?q=`), scoped to the active brand and never cached. A product shows only when it is live, visible to the brand, and passes `canPublish()` again at read time, so a live row edited by hand in the database that breaks the gate is hidden and logged (CT-03). Internal fields (CPC file, HS code) are never sent.
  - Storefront pages: collection grid (tiles linked from the home collection tiles), product page (gallery, variant picker that changes the price, delivery window, compliance badges, a disabled "Add to cart"), search (header search box, every word must match title or description, `%` and `_` literal), and a 404 page. The home page product grid loads its `productSlugs`.
  - Raw HTML for `/products/:slug` and `/collections/:slug` carries the page's own tags and JSON-LD. Unknown, hidden, draft, retired and gate-failing pages return HTTP 404 with the app shell. Unknown `/api/*` paths return JSON 404 instead of the HTML shell.
  - `GET /api/media/products/:slug/:file` serves live products' images from R2 with `max-age=86400`, an ETag and 304 answers; drafts, unrecorded files and bad names give 404.
  - `GET /robots.txt` and `GET /sitemap.xml` (per brand: home, visible collections, visible products with `lastmod`, policy pages).
  - `npm run db:seed:catalog:local` loads the demo catalog into the local database and R2 and refuses a live product that fails the gate. It has no remote mode, because real catalog data never lives in this repo. `npm run db:seed:local` now runs the brand seed then the catalog seed (the Playwright server calls it).
- Tests and exact results:
  - `npm run build` — pass. Client `dist/client/assets/index-CTEYlcHr.js` 617.99 kB, gzip 191.49 kB (budget 250 kB). Worker `dist/worker/index.js` 401.06 kB, gzip 92.34 kB.
  - `npm run test:unit` — pass, 18 files, 129 tests. client 22, worker 40 (inside workerd), shared 67.
  - `npm run leak-check` — pass; it printed "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 46 passed, 20 skipped (the evidence captures, which run only with `EVIDENCE=1`). Run three times in a row with the same result. Covers browse, variants, delivery window, badges, search, 404 status, hidden products, raw-HTML tags and JSON-LD, robots and sitemap, and axe, at 390x844 and 1440x900 in both brands.
  - `npx wrangler deploy --dry-run` — pass. No upload.
- Evidence (demo brands only; viewport-sized, 390x844 or 1440x900):
  - `.docs/evidence/03-catalog/demo-collection-390x844.png`, `demo-collection-1440x900.png` — Sunny Demo Co. Desk toys collection tiles
  - `.docs/evidence/03-catalog/demo-alt-collection-390x844.png`, `demo-alt-collection-1440x900.png` — Slate Demo Studio Desk accessories collection (`clean` preset, different products)
  - `.docs/evidence/03-catalog/demo-product-390x844.png`, `demo-product-1440x900.png` — Orbit spinner product page: gallery, variants, delivery window, badges
  - `.docs/evidence/03-catalog/demo-alt-product-390x844.png`, `demo-alt-product-1440x900.png` — the shared Glow desk lamp in the other brand
  - `.docs/evidence/03-catalog/demo-search-390x844.png`, `demo-search-1440x900.png` — search results for "lamp"
  - `.docs/evidence/03-catalog/demo-alt-not-found-390x844.png`, `demo-alt-not-found-1440x900.png` — the 404 page for an unknown product
- Earlier-slice defects fixed: none. Slice 2 tests changed by design: the worker test that used `/robots.txt` as the pass-through example now uses `/favicon.svg` (the Worker serves `robots.txt` itself), and the client test for the placeholder search page now checks the empty-search state. The `db:seed:local` script was split into `db:seed:brands:local` plus the catalog seed.
- Known limitations / follow-ups:
  - "Add to cart" is disabled and says ordering is not open — Slice 4
  - Collection and tile blurbs come from brand data; a collection page title and description are shared across brands — Slice 6 (brand and product editors)
  - Products, images and visibility are edited only by the seed script; no admin screen, image upload, or publish UI yet. The publish gate is enforced in the seed and again when reading — Slice 6
  - Delivery window uses calendar days and does not skip weekends or holidays — Slice 11 if wanted
  - Search is a simple word match (SQL `LIKE`), with no ranking or typo handling — later if needed
  - No stock or availability data (NG-05): JSON-LD says `InStock` for every live variant
  - `@tanstack/react-query` and the Hono RPC client are not used (see library notes) — optional in Slice 4 if the cart wants them
  - Policy pages and the shipping page's delivery text are still placeholders — Slice 11
  - The demo catalog seed is local only; a preview deploy needs its own seed step — Slice 7
- Status: COMPLETE
- Commit: `feat(slice-03): catalog`

## Slice 04 — cart, Stripe Checkout, and webhooks — 2026-11-22

- Starting commit: `b6217366e2680329a0bfcd7009dcd46970b3d7cb` (`feat(slice-03): catalog`)
- Working tree at start: clean
- GOAL clauses addressed: CP-01 (hosted Stripe session only; no card data in our code), CP-02 (per-brand `branding_settings`, US-only allowed countries from the brand's markets, shipping options, promotion codes, descriptor suffix, metadata), CP-03 (signature-verified, idempotent webhook; one paid session makes one order), CP-04 (`PAYMENTS_MODE=fake`, refused unless `APP_ENV` is development or test), CP-05 (secrets only as Wrangler secrets or `.dev.vars`), CT-02 (server-computed prices), BT-04 (checkout branding and the confirmation email follow the brand), OF-07 (order lookup by number and email, rate-limited), NG-02 (no accounts), AQ-01, AQ-02 (browse, cart, fake checkout, order creation and status page in end-to-end tests; simulated fulfillment is Slice 5), AQ-03 (`STRIPE_API_BASE`, default `https://api.stripe.com`), P-03, P-04, P-05 (client 198.07 kB gzipped)
- Library research and decisions:
  - Added `stripe` 23.2.0 and `zustand` (both on the approved list in BUILD_PLAN Section 2). No other dependency. `@tanstack/react-query`, the Hono RPC client and React Email stay unused (the confirmation is a small plain text plus HTML template; brand-themed React Email templates are Slice 5).
  - Stripe SDK: fetch HTTP client, `host`, `port` and `protocol` taken from `STRIPE_API_BASE`; webhook checks use `constructEventAsync` with the SubtleCrypto provider; the session create call uses an idempotency key derived from our checkout id. Stripe's docs list `branding_settings` fields `display_name`, `button_color`, `background_color`, `border_style` (pill, rounded, rectangular) and `font_family` (including `default`, `inter`, `lato`), which settles the Slice 2 follow-up: the brand's current `fontFamily` values are valid. The calls were tested against a stand-in only, never against live Stripe.
  - `BrandConfig.checkout.primaryColor` has no Stripe counterpart. `button_color` comes from `checkout.buttonColor` and `background_color` from the theme's page background. Logo and icon are not sent: Stripe takes PNG or JPG and the demo logos are SVG.
  - The server writes a `checkout_sessions` record (with the prices it computed) before opening the Stripe session and puts its id in the session metadata. The webhook rebuilds the order from that record and refuses a paid session whose currency, subtotal, shipping or total do not match it. The order is never built from the browser or from Stripe's line items.
  - Idempotency: processed event ids are stored; `orders.stripe_session_id` is unique; the workflow start and the confirmation email are claimed with a conditional update, so racing deliveries do one each. The event id is recorded last, so a failed delivery is retried.
  - Order numbers are `<orderPrefix>-<n>` from a per-brand counter starting at 1001.
  - Rate limiting uses the Workers `ratelimits` binding `LOOKUP_LIMITER` (10 per 60 s per client address). It runs in local workerd, so the worker test exercises it.
  - Shipping is a demo flat rate: $4.99, free from $50.00 (`src/shared/checkout/shipping.ts`), with the delivery estimate taken from the slowest shipping profile in the cart.
- Files changed:
  - Config: `wrangler.jsonc` (`PAYMENTS_MODE: "stripe"` var, `LOOKUP_LIMITER`), `worker-configuration.d.ts` (regenerated), `vite.config.ts`, `playwright.config.ts`, `vitest.config.ts` (local runs opt in to `PAYMENTS_MODE=fake`), `package.json`, `package-lock.json`
  - Database: `src/db/schema.ts` (`checkout_sessions`, `webhook_events`, `order_counters`, `orders`, `order_items`, `email_outbox`), `migrations/0003_orders.sql`, `migrations/meta/0003_snapshot.json`, `migrations/meta/_journal.json`
  - Shared: `src/shared/checkout/{types,shipping}.ts`, test `checkout.test.ts`, `src/shared/wrangler-config.test.ts`
  - Worker: `src/worker/env.d.ts`, `src/worker/payments/{mode,stripe,webhook}.ts`, `src/worker/checkout/{api,pricing}.ts`, `src/worker/orders/{api,create}.ts`, `src/worker/notify/email.ts`, `src/worker/api/dev.ts`, `src/worker/index.ts`, `src/worker/seo/feeds.ts` (robots disallows cart, checkout, orders, dev), `src/worker/catalog/repository.ts` (exports `publishable`), `src/worker/workflows/order-workflow.ts` (typed params), test `src/worker/checkout/checkout.test.ts`
  - Client: `src/client/cart/{store,api}.ts` and `cart.test.tsx`, `src/client/storefront/pages/{Cart,Checkout,OrderLookup,Outbox}.tsx`, `Product.tsx`, `Simple.tsx`, `App.tsx`, `Layout.tsx`, `src/client/catalog/catalog.test.tsx`
  - End-to-end and evidence: `e2e/checkout.spec.ts`, `e2e/catalog.spec.ts`, `e2e/evidence.spec.ts`, `.docs/evidence/04-cart-checkout/*.png`, `.docs/handoff.md`
- Behavior implemented:
  - A Zustand cart keyed by brand, saved in the browser (memory fallback when storage is blocked), holding only variant ids and quantities (1 to 10 each, up to 20 lines). The product page adds the chosen variant; the header cart shows the count for the active brand.
  - `POST /api/cart/quote` prices a cart for display with the same function checkout uses. A variant is sold only while its product is live, visible to the brand and passes `canPublish()` (CT-03).
  - `POST /api/checkout` takes ids and quantities only (a price in the request is ignored), refuses carts with unavailable items (409) or mixed currencies, and opens a hosted session (CP-01, CP-02), or in fake mode a fake session. Stripe failures give 502 and leave no record; a missing key or a blocked mode gives 503.
  - `PAYMENTS_MODE=fake` serves `/checkout/fake/:id`, a stand-in payment page that builds the same `checkout.session.completed` event and runs it through the real event handler. It exists only when `APP_ENV` is development or test; with `production`, `staging` or no value it is hidden and checkout answers 503 (CP-04).
  - `POST /api/webhooks/stripe` verifies the signature, skips duplicates, creates the order with its brand-prefixed number, starts `ORDER_WORKFLOW` (one instance per order, id = order id; the workflow body is still empty), and sends the confirmation through `EmailSender`. `checkout.session.expired` marks the record expired; a delayed payment waits for `async_payment_succeeded`; sessions this store did not open are ignored.
  - `EmailSender` has two implementations: an outbox table (development and test), shown at `/dev/outbox`, and Cloudflare Email Sending (needs the `EMAIL_FROM` setting). A failed email never fails the webhook.
  - Pages: cart, success (clears the cart, waits for the webhook's order, shows the number and a masked email), order lookup (also linked from the footer), the outbox viewer. `POST /api/orders/lookup` answers 404 for a wrong number, wrong email or another brand alike, and 429 over the limit.
- Tests and exact results:
  - `npm run build` — pass. Client `dist/client/assets/index-B7GBeWpt.js` 640.12 kB, gzip 198.07 kB (budget 250 kB). Worker `dist/worker/index.js` 1,032.96 kB, gzip 190.81 kB. A plain build writes `"APP_ENV":"production","PAYMENTS_MODE":"stripe"` into `dist/worker/wrangler.json`.
  - `npm run test:unit` — pass, 21 files, 183 tests. client 36, worker 76 (inside workerd), shared 71. Covers: bad signature, missing signature and missing secret; duplicate event; racing and repeated deliveries of one session; tampered price (a price in the request, and mismatching amounts in the event); expired session (event and fake page, 410); fake mode refused in production, staging and unset; the configured Stripe base URL; branding, countries, shipping, promo codes, suffix and metadata in the session; per-brand order numbers; lookup matching and rate limit; per-brand cart.
  - `npm run leak-check` — pass; it printed "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 56 passed, 24 skipped (the evidence captures, which run only with `EVIDENCE=1`). New: browse, cart, fake checkout, success, lookup and outbox in both brands at 390x844 and 1440x900 with axe WCAG 2.2 AA on every page, wrong-email lookup, per-brand cart, empty cart.
  - `npx wrangler deploy --dry-run` — pass. Bindings include `LOOKUP_LIMITER` (10 requests/60s) and `PAYMENTS_MODE ("stripe")`. No upload.
- Evidence (demo brands only; viewport-sized, 390x844 or 1440x900), in `.docs/evidence/04-cart-checkout/`:
  - `demo-cart-*.png`, `demo-alt-cart-*.png` — the cart in each brand: server price, quantity controls, shipping, total, checkout button
  - `demo-fake-checkout-*.png`, `demo-alt-fake-checkout-*.png` — the test payment page with the order summary and address form
  - `demo-success-*.png`, `demo-alt-success-*.png` — the thank-you page with the order number
  - `demo-order-lookup-*.png`, `demo-alt-order-lookup-*.png` — the lookup result: status, items, total, tracking note
  - `demo-outbox-*.png`, `demo-alt-outbox-*.png` — the confirmation email in the development outbox, in the brand's name
- Earlier-slice defects fixed: none. Slice 3 tests changed by design: the product-page tests expected a disabled "Add to cart".
- Known limitations / follow-ups:
  - Orders are created with status `paid` only. The state machine and `order_events` (append-only, who and when) start in Slice 5 — Slice 5
  - The workflow instance starts but does nothing yet; routing, placement, the ship-by timer and the late notice — Slice 5
  - The confirmation is a plain template. If its first send fails the order keeps `confirmation_sent_at` empty but the event is marked handled, so it is not retried automatically; the brand-themed emails and a resend path — Slice 5
  - Shipping price and the free-shipping threshold are demo constants, not brand or product data; the brand-level setting, if wanted, needs a `BrandConfig` change — Slice 6 (brand editor) or on request
  - `checkout.primaryColor` is unused; no logo or icon is sent to Stripe (SVG) — Slice 7 or later, with PNG brand assets
  - Not tested against real Stripe, only a stand-in and signed fixture events; the user's Stripe test-mode order after Slice 7 is the first real check — Slice 7
  - Production email needs the `EMAIL_FROM` setting (a verified sender address) and a Stripe webhook endpoint `/api/webhooks/stripe` with `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` secrets — Slice 7 (`DEPLOY.md`)
  - Order lookup is limited per client address with the Workers rate limit, which is approximate by design; Turnstile is not on this form — Slice 11
  - No tax, discount-code management or refunds yet (promo codes are entered on Stripe's page); Stripe refunds — Slice 6
  - Personal data (email, address) is stored on orders; the cleanup job — Slice 11
  - Cart and checkout pages are not in the sitemap and are disallowed in `robots.txt`
- Status: COMPLETE
- Commit: `feat(slice-04): cart, Stripe Checkout, and webhooks`

## Slice 05 — order core, workflow, mock vendors, simulator — 2026-11-22

- Starting commit: `c0e81cb5685dd49647678ef969811f0d18d58d45` (`feat(slice-04): cart, Stripe Checkout, and webhooks`)
- Working tree at start: clean
- GOAL clauses addressed: OF-01 (one shared state machine; every move is an append-only `order_events` row with actor and time), OF-02 (an `OrderWorkflow` per paid order; timeouts become operator tasks), OF-03 (`VendorAdapter` interface, registry, router with fallback; `MockAdapter` passes a shared conformance suite), OF-06 (ship-by timer, delay notice with a one-click cancel and refund), OF-07 (status page shows tracking and history), OF-08 (all eight scenarios run offline through the real workflow; snapshot-tested timelines), BT-04 (all customer emails follow the brand), AQ-01, AQ-02 (simulated fulfillment and the status page in end-to-end tests), AQ-03 (refunds use the configured `STRIPE_API_BASE`), CP-04 (fake refunds only where fake payments are allowed)
- Library research and decisions:
  - Added `yaml` (scenario files) and the React Email packages `@react-email/render`, `html`, `body`, `container`, `heading`, `text`, `button`, `link`, `section`, `hr` (the individual packages, not the `components` bundle). Both are on the approved list in BUILD_PLAN Section 2. The render package's `workerd` export works inside the Worker and in the tests. No other dependency.
  - Workflows: tested with `introspectWorkflowInstance` from `@cloudflare/vitest-plugin` (sleeps off, `mockEvent`, `forceEventTimeout`). A forced event timeout makes `waitForEvent` throw, which the workflow treats as a timeout answer. Workerd prints `WorkflowTimeoutError ... uncaught exception` lines for these forced timeouts; they are engine noise, the tests pass and vitest reports no unhandled errors.
  - The workflow works on the order's own clock (`tick`): an event may carry `at`, a timeout happens at its deadline, an event with no `at` uses the real time. That is how a month of waiting runs in seconds, and production events (no `at`) get the real clock. A test covers the no-`at` case.
  - FTC rules (BUSINESS_NOTES 2.6) as built: the promised ship date is the order date plus the slowest handling time (`handling_days_max`) in the cart; the workflow's own ship-by date is 2 days earlier (at least 1 day after the order). First timeout: status `late`, delay notice with a definite revised date promised + 14 days (never more than 30), silence counts as consent, one-click cancel link. Second timeout: a "do you still want to wait?" email asking for an answer within 7 days, with keep and cancel links; no answer means cancel and refund. After 3 delay rounds the order is refunded. Every notice, consent and refund is an `order_events` row. The cancel and keep pages never act on page load, only on a button press, so a mail scanner cannot cancel an order.
  - A placement that fails with no fallback, or a vendor that does not confirm within 1 day, moves the order to `needsAttention` and opens an operator task. The operator has until the internal ship-by date; with no answer the order is refunded so the customer is never left past the promised date without word. The operator answers with a `operator-resolved` event (`retry` or `refund`); the admin screen that sends it is Slice 6.
  - Refunds: the whole order, idempotent at Stripe (key `refund-<order id>`), only where the state machine allows `refunded` (from `late` and `needsAttention`). The Stripe payment intent is now stored on the order (from the webhook). In fake mode the refund is a recorded fake reference. A vendor order that is already placed is not cancelled by the refund: an operator task `cancel_vendor_order` is opened.
  - `shipped` is when every line has shipped with tracking. Partial shipment: each parcel is recorded and emailed as it ships; the order moves to `shipped` when the last line ships. Lost parcel: no delivery after 60 days opens a task and the order stays `shipped` (there is no refund edge after shipping in the lifecycle; that is an operator decision).
  - Scenario files hold one made-up vendor script (and an optional fallback vendor, the customer and the operator), in days after the order. `MockAdapter` replays the script named in the offer's `adapter_config` (`{"scenario":...,"role":...}`, or an inline `{"script":...}`). A planner (`src/worker/simulator/plan.ts`) turns a scenario into the events and timeouts to feed the real workflow, using the same date functions the workflow uses.
  - Vendor events in development: `POST /api/dev/orders/:number/vendor-events` (404 unless `APP_ENV` is development or test) sends the events a real adapter would. The end-to-end test uses it to play the vendor.
- Files changed:
  - Database: `src/db/schema.ts`, `migrations/0004_order_core.sql` (`order_events` with triggers that refuse update and delete, `vendors`, `vendor_offers`, `fulfillments`, `operator_tasks`, and four columns on `orders`), `migrations/meta/0004_snapshot.json`, `migrations/meta/_journal.json`
  - Shared: `src/shared/orders/{state-machine,policy,scenario,timeline}.ts` and tests (`state-machine.test.ts`, `scenario.test.ts`), `src/shared/checkout/types.ts` (lookup result gains `timeline`, `expectedShipBy`, tracking notes)
  - Worker: `src/worker/orders/{events,lifecycle,actions}.ts`, `src/worker/orders/api.ts` (lookup now returns history and tracking; `POST /api/orders/cancel` and `/keep`), `src/worker/orders/create.ts`, `src/worker/payments/webhook.ts` and `src/worker/checkout/api.ts` (payment intent), `src/worker/workflows/order-workflow.ts`, `src/worker/fulfillment/{router,scenarios}.ts`, `src/worker/fulfillment/adapters/{types,mock,registry}.ts`, `src/worker/notify/{email.ts,templates.tsx}` (React Email templates: confirmation, delay notice, wait confirmation, shipped, delivered, refund), `src/worker/api/dev.ts`, `src/worker/simulator/{plan,run,timeline}.ts`, `src/worker/simulator/{scenarios.test.ts,simulate.sim.ts}`, `src/worker/orders/orders.test.ts`, `src/worker/test/migrate.ts`
  - Fixtures and docs: `fixtures/scenarios/*.yaml` (8), `fixtures/vendors/vendors.json` (two made-up vendors), `.docs/scenarios/*.md` (generated timelines)
  - Scripts and config: `scripts/simulate.mjs`, `scripts/simulate.test.ts`, `scripts/catalog-seed.mjs` (seeds the vendors and one mock offer per vendor per variant) and its test, `vitest.config.ts` (worker tests get a 30 s timeout), `vitest.simulate.config.ts`, `package.json` (`simulate`, `scenarios:docs`), `.gitignore` (`.simulate/`)
  - Client: `src/client/storefront/pages/{OrderLookup,OrderAction}.tsx`, `src/client/storefront/App.tsx`, `src/client/cart/api.ts`, tests `src/client/orders/orders.test.tsx`, `src/client/cart/cart.test.tsx`
  - End-to-end and evidence: `e2e/fulfillment.spec.ts`, `e2e/checkout.spec.ts`, `e2e/evidence.spec.ts`, `.docs/evidence/05-order-workflow/*.png`
- Behavior implemented:
  - A paid order is now routed to a vendor offer (primary, then fallbacks), placed through the offer's adapter, and followed through confirmation, shipping and delivery by `OrderWorkflow`, with every move on the order's record.
  - The customer's status page shows "Being prepared", "Delayed", "Shipped" (with carrier and tracking), "Delivered" or "Refunded", a plain-words history, and the new ship date while delayed. No vendor names, costs or internal states appear.
  - Delay notice, "still want to wait?", shipped, delivered and refund emails go out in the brand's name and colors; in development they land in the outbox.
  - `npm run simulate -- <scenario>` (or `all`, or `--list`) prints a readable timeline of a scenario run through the real workflow. `npm run scenarios:docs` regenerates `.docs/scenarios/*.md`; `npm run test:unit` fails if the workflow's behavior changes from those files.
- Tests and exact results:
  - `npm run build` — pass. Client `dist/client/assets/index-uq49PiKs.js` 643.83 kB, gzip 199.12 kB (budget 250 kB). Worker `dist/worker/index.js` 1,582.48 kB, gzip 351.60 kB (React Email's renderer is most of the growth).
  - `npm run test:unit` — pass, 27 files, 268 tests. client 43, worker 125 (inside workerd), shared 100. New coverage: exhaustive state machine (every one of the 81 pairs), the date policy, scenario files parse and are registered, the planner, append-only triggers, event idempotency and refused transitions, the adapter conformance suite over every scenario vendor, registry and router (fallback, unknown adapter, no offer), eight scenario timeline snapshots, the FTC rules (first notice before the promised date, silence consent, second delay with and without consent, three-round limit, operator refund, operator task), cancel and keep links (bad token, wrong brand, wrong state, repeat), the status page data, refunds against a Stripe stand-in, the six email templates, and the cancel and keep pages.
  - `npm run leak-check` — pass; it printed "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 64 passed, 28 skipped (the evidence captures, which run only with `EVIDENCE=1`). New: an order reaches "Shipped" with tracking and history on the status page in both brands at 390x844 and 1440x900, with axe WCAG 2.2 AA; the cancel page with a bad link, with axe.
  - `npx wrangler deploy --dry-run` — pass. No upload.
- Evidence (demo brands only; viewport-sized), in `.docs/evidence/05-order-workflow/`:
  - `demo-order-shipped-*.png`, `demo-alt-order-shipped-*.png` — the status page for a shipped order: status, carrier and tracking, history
  - `demo-shipping-email-*.png`, `demo-alt-shipping-email-*.png` — the shipping email in the development outbox, in each brand's name
  - `demo-cancel-page-*.png`, `demo-alt-cancel-page-*.png` — the page behind the cancel link in a delay notice, before the button is pressed
  - The scenario timelines are text evidence: `.docs/scenarios/<scenario>.md` for all eight scenarios
- Earlier-slice defects fixed: none. Slice 4 tests changed by design: the order's status is no longer always `paid` right after the webhook (the workflow starts at once), so the webhook test accepts `paid`, `placing` or `needsAttention`, and the end-to-end lookup accepts "Order received" or "Being prepared". The status page's `ORDER_STATUS_LABELS` moved to `src/shared/orders/state-machine.ts`.
- Known limitations / follow-ups:
  - The admin screens (task inbox, order timeline, refunds, vendors and offers) and the call that answers `operator-resolved` — Slice 6. Until then an operator task can only be answered by sending the event to the instance.
  - `operator_tasks` is a minimal table so timeouts have somewhere to land (the plan lists it under Slice 6 work); Slice 6 may extend it.
  - Only the `mock` adapter is registered. An offer naming `assisted`, `cj` or `buckydrop` raises an operator task ("no adapter available") — Slices 6 and 9. `getStatus`, `cancel` and `parseWebhook` are in the interface but unused; vendor tracking polls and webhooks are Slice 9. Refunding an order whose vendor order is placed does not call `cancel`; it opens a task — Slice 6 or 9.
  - Emails and their order events are not one transaction: a step that fails between sending and recording could send twice on retry. Rare; accepted for now — Slice 11 review.
  - The delay and refund emails have been rendered and sent only through the development outbox; real Email Sending needs `EMAIL_FROM` — Slice 7.
  - Refunds were tested against a stand-in Stripe server only; the first real refund is the user's Stripe test-mode check after Slice 7.
  - Offers' `cost_cents` and the demo vendors' costs are made-up shares of the price; margin checks are Slice 8.
  - Shipping and refund wording in the emails is plain and not reviewed by a lawyer; policy pages — Slice 11.
  - Personal data on orders and events (email, address) needs the cleanup job — Slice 11.
- Status: COMPLETE
- Commit: `feat(slice-05): order core, workflow, mock vendors, simulator`

## Slice 06 — admin back office and assisted vendors — 2026-11-22

- Starting commit: `4fad9f9acb52c26f6f060367a544d80d783fb9e0` (`feat(slice-05): order core, workflow, mock vendors, simulator`)
- Working tree at start: clean
- GOAL clauses addressed: AD-01 (Access token checked in the Worker for `/admin` and `/api/admin/*`; development bypass only when `APP_ENV` is exactly `development`; fails closed), AD-02 (orders, tasks, products, vendors and offers, brands with live preview; the simulator screen is not part of this slice), OF-03 (`AssistedAdapter` registered; one new adapter result), OF-04 (nothing is bought unattended: a person places assisted orders), OF-05 (vendor payment is recorded by the operator, which is the approval; no auto-pay), CT-01, CT-03 (image upload to R2; the publish gate runs on save and its messages show per field), BT-01, BT-05 (brand editor validates with the storefront's Zod schema), P-05 (admin is its own entry and chunk), AQ-01, AQ-02 (the assisted order end to end), AQ-03 (`ACCESS_BASE_URL` for the certificate service; `OPERATOR_WEBHOOK_URL` is the webhook base)
- Library research and decisions:
  - Added `react-admin` 5.15.7 and `@mui/icons-material` 9.5.0, both on the approved list in BUILD_PLAN Section 2 (react-admin declares MUI 9 support; it brings `ra-core`, `ra-ui-materialui`, `react-hook-form` and `@tanstack/react-query`). No other dependency.
  - Access token: verified in the Worker with SubtleCrypto (RS256 only; signature against the team's published keys, `exp`, `nbf`, `iss`, `aud`). Keys come from `<ACCESS_BASE_URL or https://ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs`, cached 10 minutes, refetched once for an unknown key id. New settings: `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, optional `ACCESS_BASE_URL` (non-secret, set in the dashboard; `keep_vars` keeps them); `OPERATOR_EMAIL` (non-secret) and `OPERATOR_WEBHOOK_URL` (a secret). None is in `wrangler.jsonc`.
  - The back office is a second Vite entry (`admin/index.html` -> `/admin/`), react-admin with hash routing, so only `/admin` and `/admin/` need the Worker's guard. Its data provider is a small custom one (`src/client/admin/api.ts`) over `/api/admin`; no `ra-data-*` package.
  - Assisted flow: `AssistedAdapter.placeOrder` returns a new result, `awaiting_operator`, with a `place_vendor_order` task holding the Chinese and English message (`src/shared/orders/assisted-message.ts`: wechat, whatsapp, email, web; each asks for neutral packaging and DDP). The router records the line as placed with vendor reference `pending` and opens the task. The workflow waits for the operator until the internal ship-by date (instead of the usual 1 day) while a `pending` line exists. Completing the task records reference, cost, payment method and the operator's address (event `vendor_order_recorded`), opens an `enter_tracking` task, and when the last place task of the order is done sends `vendor-confirmed` (or `operator-resolved` retry then `vendor-confirmed` if the order was already waiting on an operator). Completing the tracking task sends a `shipped` event for that line, so partial parcels work like any adapter's. Other tasks are answered with retry, refund or dismiss (`operator-resolved` event).
  - Operator notifications: when a task opens, `OPERATOR_EMAIL` gets an email through `EmailSender` (the outbox in development) and `OPERATOR_WEBHOOK_URL`, if set, gets a JSON post (`text`, `content`, order number, task, admin link; nothing about the customer). A failed notice is logged and never fails the order. The follow-up tracking task does not notify the operator who just finished the previous one.
  - Refund from the admin reuses `refundOrder`, so the state machine still decides (delayed or needing attention only); it ends the workflow instance and closes the order's open tasks.
  - Reference design vs plan: it agrees with BUILD_PLAN on every point this slice touches (tiles, links, owners); nothing needed overriding.
- Files changed:
  - Database: `src/db/schema.ts` (`fulfillments.payment_method`; `operator_tasks.resolution`, `resolved_by`), `migrations/0005_admin_tasks.sql` with its snapshot and journal entry, `src/worker/test/migrate.ts`
  - Shared: `src/shared/admin/schemas.ts`, `src/shared/orders/assisted-message.ts`, `src/shared/orders/timeline.ts` (two new event descriptions)
  - Worker: `src/worker/admin/{access,api,orders,tasks,task-actions,products,vendors,brands,images,util}.ts`, `src/worker/fulfillment/adapters/{assisted,registry,types}.ts`, `src/worker/fulfillment/router.ts`, `src/worker/workflows/order-workflow.ts`, `src/worker/orders/lifecycle.ts` (`openOperatorTask` takes `env` and notifies), `src/worker/notify/operator.ts`, `src/worker/index.ts`, `src/worker/env.d.ts`
  - Client: `admin/index.html`, `src/client/admin/{main,AdminApp,api,format,orders,tasks,products,vendors,brands}` and `admin.test.tsx`
  - Config: `vite.config.ts` (second client entry; `OPERATOR_EMAIL` pass-through for end-to-end runs), `playwright.config.ts`, `package.json`, `package-lock.json`
  - Tests: `src/worker/admin/{access,admin}.test.ts`, `src/worker/checkout/checkout.test.ts` (applies migration 0005), `e2e/admin.spec.ts`, `e2e/evidence.spec.ts`
  - Evidence and docs: `.docs/evidence/06-admin/*.png`, `.docs/handoff.md`
- Behavior implemented:
  - `/admin/` and `/api/admin/*` refuse every request without a valid Access token, except under the development bypass. `/api/webhooks/*` is untouched (its Access bypass is a Slice 7 dashboard step).
  - Orders: list with search and status filter; record with items, address, vendor orders (reference, cost, how paid, tracking), tasks and the timeline with who acted; whole-order Stripe refund with a confirmation.
  - Tasks inbox: open tasks first, filter by order or title; the assisted task shows the message in both languages with copy buttons, then a form for reference, amount paid and payment method; then the tracking form. Questions (vendor silent, placement rejected, and so on) take retry, refund or dismiss.
  - Products: list, create, edit (variants, brands, collections, compliance), image upload and removal (R2, checked by content, up to 2 MB). A draft saves half filled; going live runs `canPublish()` and shows each blocker on its field.
  - Vendors and offers: create, edit, switch off; delete refused when in use. An assisted offer must name its channel.
  - Brands: list, edit, create; quick fields plus a JSON editor checked live with the storefront's schema, a live preview drawn with the real theme factory and home sections, logo and favicon upload, hostname and order-prefix uniqueness.
- Tests and exact results:
  - `npm run build` — pass. Client: storefront `main-*.js` 10.68 kB gzip plus shared chunk 206.14 kB gzip = about 216.8 kB gzip initial JavaScript (budget 250 kB; it was 199.12 kB before, because the two entries now share one chunk); the admin entry adds 181.54 kB gzip. Worker `dist/worker/index.js` 1,648.88 kB, gzip 368.74 kB.
  - `npm run test:unit` — pass, 30 files, 318 tests. client 45, worker 173 (inside workerd), shared 100. New: Access token (21 tests), assisted messages, the assisted flow through the real workflow, retry/refund/dismiss, operator email and webhook against a stand-in, admin refund against a Stripe stand-in, products and the publish gate, image upload, vendors and offers, brands, client helpers.
  - `npm run leak-check` — pass; it printed "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 70 passed, 28 skipped (the evidence captures, which run only with `EVIDENCE=1`); run twice in a row. New: the assisted order end to end in both viewports (fake order, task, operator email in the outbox, bilingual message, record and tracking, customer sees tracking, axe WCAG 2.2 AA clean on the task page and status page), back-office lists and brand preview, the publish gate error.
  - `npx wrangler deploy --dry-run` — pass. No upload.
  - The first `npm run test:unit` on the clean start failed one test in `orders.test.ts` and passed on an immediate re-run and in isolation: a flake, not a code problem.
- Evidence (demo brand; viewport-sized), in `.docs/evidence/06-admin/`, each at 390x844 and 1440x900:
  - `demo-task-inbox-*.png` — the inbox listing the assisted order's task
  - `demo-task-place-order-*.png` — the task with the order message in Chinese and English, copy buttons, and the form for reference, cost and payment method
  - `demo-task-tracking-*.png` — the tracking form
  - `demo-order-record-*.png` — the order after the operator worked: shipped, vendor order with reference and cost, tasks, timeline
  - `demo-product-publish-blocked-*.png` — the product editor refusing to go live, naming the missing HS code
  - `demo-vendors-*.png` — the vendor list
  - `demo-brand-editor-preview-*.png` — the brand editor with the live preview
- Earlier-slice defects fixed: the workflow's "operator chose retry" step used to close every open task of the order; it now leaves `place_vendor_order` and `enter_tracking` tasks open (they are jobs, not questions). `openOperatorTask` now takes `env` instead of `db` so it can notify.
- Known limitations / follow-ups:
  - The back office is built for a laptop. At 390 px the wide tables and forms scroll sideways (the mobile screenshots show it). P-03 covers storefront flows — polish if wanted, Slice 11.
  - Refunds exist for orders that are delayed or need attention only (the state machine has no refund edge after shipping). Refunds, partial refunds and reshipment for shipped or delivered orders — Slice 10.
  - `DEPLOY.md` must say: set `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `OPERATOR_EMAIL` and the `OPERATOR_WEBHOOK_URL` secret; protect `/admin*` and `/api/admin*` but bypass `/api/webhooks/*` — Slice 7.
  - The Access check was tested with signed tokens and a stand-in certificate server, never against real Cloudflare Access — the user's preview deploy after Slice 7.
  - Auto-pay with a spending limit per vendor, and the `cj` and `buckydrop` adapters — Slice 9. Offers naming them still raise a task.
  - Admin screens not built: sourcing (Slice 8) and the simulator screen (AD-02 lists it; `npm run simulate` and the scenario docs cover it until then) — Slice 8 or 11.
  - Admin code files under `/assets/` are served without the guard (hashed code, no data); the HTML and every API call are guarded.
  - Collections and shipping profiles have no editor; they are read-only choices in the product form — Slice 8 if wanted.
  - An uploaded brand logo appears in the live preview only after the brand is saved.
  - Shipping price and the free-shipping threshold are still demo constants (Slice 4 follow-up); not added to the brand editor because it needs a `BrandConfig` change and a product decision.
  - Storefront initial JavaScript grew from 199.1 to 216.8 kB gzip because the two entries share a chunk; still under budget — recheck in Slice 11.
- Status: COMPLETE
- Commit: `feat(slice-06): admin back office and assisted vendors`

## Slice 06 — correction 1 — 2026-11-22

- Starting commit: `5c00d1182e8de709ba36bfc4ce412de9562211e2` (`feat(slice-06): admin back office and assisted vendors`)
- Review items fixed:
  1. `AssistedAdapter` was never run through the shared conformance suite (OF-03). `orders.test.ts` now runs `conformance()` for the assisted adapter on all four channels (wechat, whatsapp, email, web), next to the mock scenarios.
  2. The adapter returned a fourth result shape, `awaiting_operator`, outside the Section 2 contract (placed, needs_operator, rejected). The shape is removed from `PlaceOrderResult`. The adapter now answers `needs_operator` with a task of kind `place_vendor_order` (exported as `PLACE_BY_HAND_TASK_KIND` in `adapters/types.ts`). The router treats a `needs_operator` task of that kind as "a person places this line" (recorded as placed, vendor reference `pending`) instead of a failure; every other `needs_operator` still moves the order to needsAttention. The workflow is unchanged by this correction. The suite's "one of the three allowed shapes" check is now true for every adapter.
- Files changed: `src/worker/fulfillment/adapters/{types,assisted}.ts`, `src/worker/fulfillment/router.ts`, `src/worker/orders/orders.test.ts`, `src/worker/admin/admin.test.ts`, `.docs/handoff.md`
- Tests and exact results:
  - `npm run build` — pass
  - `npm run test:unit` — pass, 30 files, 322 tests (client 45, worker 177, shared 100)
  - `npm run leak-check` — pass; skipped, no `private/denylist.txt`
  - `npm run test:e2e` — pass, 70 passed, 30 skipped (evidence captures, `EVIDENCE=1` only)
- Status: COMPLETE
- Commit: `fix(slice-06): run the assisted adapter through the conformance suite`

## Slice 07 — private preview deploy kit — 2026-11-23

- Starting commit: `2e59b39e3ea823fddf9eb794fa1422f0df6a3c19` (`fix(slice-06): run the assisted adapter through the conformance suite`)
- Working tree at start: clean
- GOAL clauses addressed: AD-03 (both deployed environments have no routes, `workers_dev` and preview URLs off; the deploy script checks the built config for this before uploading), AD-04 (deploys are scripts run from the owner's machine; CI is unchanged and builds and tests only), AD-01 (DEPLOY.md: Access policies and the `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` settings; the smoke test checks the back office stays closed), CP-03 (DEPLOY.md: the `/api/webhooks/*` Access bypass; the smoke test checks an unsigned webhook gets 400), CP-04 (both environments are production-mode with `PAYMENTS_MODE=stripe`; the deploy script drops `APP_ENV`, `PAYMENTS_MODE` and `OPERATOR_EMAIL` from the shell and refuses a build that has them wrong), CP-05 (every secret goes in with `wrangler secret put`), BT-02 (no `?brand=` override in a deployed environment), P-02 (placeholders only)
- Library research and decisions:
  - No new dependency. Wrangler 4.153.0 and `@cloudflare/vite-plugin` 1.65.0 pick an environment at build time from `CLOUDFLARE_ENV`; the build writes a flattened `dist/worker/wrangler.json` for it and `wrangler deploy` follows it. Checked for both environments: the build names the right Worker, D1, R2 bucket and workflow, and `wrangler deploy --dry-run` passes.
  - Wrangler does not inherit bindings into an environment, so `env.preview` and `env.production` repeat D1, R2, the workflow, email and the lookup rate limiter. Each has its own Worker name, database, bucket, workflow name and rate-limit namespace, so preview data and production data never mix. A config test keeps the two blocks in step.
  - A build leaves `.wrangler/deploy/config.json` pointing at a one-environment `dist/worker/wrangler.json`, which would hide `--env` from later Wrangler commands. The migrate and brand-push scripts and every command in DEPLOY.md pass `-c wrangler.jsonc --env <name>` explicitly. Checked with local D1 and R2 runs against `--env preview`.
  - Real D1 ids cannot be in the tracked file. They are placeholders, DEPLOY.md has the owner paste the id locally (with `git update-index --skip-worktree`), and the deploy and migrate scripts refuse to run on a placeholder (dry runs are exempt).
  - Access, Stripe webhook and Email Sending steps are written from the plan and earlier slices' research; none could be tried here (no Cloudflare or Stripe account). Email Sending is a public beta, so its dashboard wording may differ.
- Files changed:
  - Config: `wrangler.jsonc` (`env.preview`, `env.production`), `package.json` (`deploy:preview`, `deploy:production`, `db:migrate:remote`, `smoke`)
  - Scripts: `scripts/deploy.mjs`, `scripts/migrate-remote.mjs`, `scripts/smoke.mjs`, `scripts/lib/targets.mjs`, `scripts/brand-push.mjs` (`--remote` now needs `--env=<preview|production>` and uses that environment's bucket)
  - Tests: `scripts/deploy.test.ts`, `src/shared/wrangler-config.test.ts`
  - Docs and evidence: `.docs/DEPLOY.md`, `.docs/evidence/07-deploy-kit/*`, `.docs/handoff.md`
- Behavior implemented:
  - `npm run deploy:preview` / `deploy:production` build with the chosen environment and check the built config (right Worker name, production mode, real Stripe payments, no routes, `workers_dev` and preview URLs off, no baked-in operator address) before `wrangler deploy`. `-- --dry-run` stops after Wrangler's dry run. Production asks you to type `production`; with no terminal it refuses unless `-- --yes`.
  - `npm run db:migrate:remote -- <env>` applies the migrations to that environment's D1 database, with the same production question.
  - `npm run brand:push -- <dir> --remote --env=<env>` writes the brand row and assets to that environment. Local use is unchanged.
  - `npm run smoke -- <url>` makes ten read-only checks: health, branded home page, `robots.txt`, `sitemap.xml`, a product page's Open Graph tags and JSON-LD, unknown API path is a JSON 404, unsigned Stripe webhook gets 400, `/api/dev/*` is 404, and `/admin/` and `/api/admin/me` are closed without an Access token. Optional `ACCESS_CLIENT_ID` / `ACCESS_CLIENT_SECRET` are sent on page checks only, never on the webhook or back-office checks. It exits 1 on any failure.
  - `.docs/DEPLOY.md` covers, with placeholders: the two environments, creating D1 and R2, secrets and settings (table), migrations, pushing the brand from `private/`, deploying, attaching the domain in the dashboard, Access policies including the webhook bypass and a service token, the Stripe test webhook, email sender DNS, the smoke test, and updating and rollback.
- Tests and exact results:
  - `npm run build` — pass. Storefront `main-*.js` 10.69 kB gzip plus the shared chunk 208.82 kB gzip (about 219.5 kB initial JavaScript, budget 250 kB); the admin entry is separate.
  - `npm run test:unit` — pass, 31 files, 337 tests. client 45, worker 177 (inside workerd), shared 115 (15 new: targets and confirmation, brand-push targets, smoke against a stand-in site including the service-token rule, and the wrangler environment blocks).
  - `npm run leak-check` — pass; "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 70 passed, 30 skipped (evidence captures, `EVIDENCE=1` only).
  - `npm run deploy:preview -- --dry-run` and `npm run deploy:production -- --dry-run` — pass; bindings listed are the environment's own D1, R2 bucket, workflow, email, rate limiter, `APP_ENV=production`, `PAYMENTS_MODE=stripe`. With `APP_ENV=development PAYMENTS_MODE=fake` in the shell the script warned and ignored both. Without `--dry-run` both refuse on the placeholder D1 id; `db:migrate:remote -- preview` refuses the same way.
  - `npm run smoke -- http://demo.localhost:8788` against `vite preview` of a plain production build (with a placeholder `STRIPE_WEBHOOK_SECRET` in a gitignored `dist/worker/.dev.vars`) — pass, all 10 checks. Against `http://127.0.0.1:8788` the product check is skipped (neutral brand, no products), 10 of 10 ok.
  - Nothing was deployed, pushed to Cloudflare, or sent to Stripe.
- Evidence (demo brand; production build served by a local preview), in `.docs/evidence/07-deploy-kit/`:
  - `demo-home-production-build-390x844.png` and `demo-home-production-build-1440x900.png` — the demo store's home page from that production-mode build, the page the smoke test passed against
  - `smoke-local-preview.txt` — the smoke test's output for that run
- Earlier-slice defects fixed: none
- Known limitations / follow-ups:
  - The user's steps after this slice: create the preview D1 and R2, paste the id locally, migrate, push the brand, deploy, set secrets, attach the domain, add the Access applications and webhook bypass, add the Stripe test webhook, onboard the sending domain, run the smoke test, then place a test-mode order (DEPLOY.md steps 1 to 10). Access, Stripe delivery and Email Sending have never been exercised against the real services.
  - The back office answers 503 until `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set; that is intended.
  - No Resend sender exists (the plan names it as a fallback behind `EmailSender`); build one only if Email Sending is not usable — user's call.
  - `database_id` values must stay local; if the owner would rather commit them, drop the placeholder check in `scripts/lib/targets.mjs`.
  - `.docs/GO_LIVE.md`, referenced by DEPLOY.md for production — Slice 11. Cron triggers and Workers observability settings are not in the config yet — Slice 9 (tracking cron) and Slice 11.
  - The smoke test's local run needs a `.dev.vars` in `dist/worker/` for the webhook check, because `vite preview` reads secrets from there; documented in DEPLOY.md.
- Status: COMPLETE
- Commit: `feat(slice-07): private preview deploy kit`

## Slice 08 — sourcing pipeline and margin calculator — 2026-11-23

- Starting commit: `d6792e822ecfd4e7a44e3b8cc58c23b4f486aa58` (`feat(slice-07): private preview deploy kit`)
- Working tree at start: clean
- GOAL clauses addressed: SR-01 (candidate board with platform, source link, trend notes, samples log, rubric, photos, compliance checklist), SR-02 (`src/shared/pricing/margin.ts`: landed cost, break-even price, contribution per order, break-even ROAS, thin-margin warnings), SR-03 (an approved candidate becomes a product draft with a vendor offer), AD-02 (sourcing screens in the back office), AD-01 (all routes under `/api/admin`, so the Access check covers them), CT-02 (every amount is integer cents; rates are basis points), CT-03 (conversion only ever makes a `draft`; compliance fields are left blank so `canPublish()` still gates going live; the checklist refuses approval without "no seeds, soil or plant material" and "not a knockoff"), P-02 (demo data only), P-05 (admin bundle stays separate), AQ-01
- Library research and decisions:
  - No new dependency. Workers AI is a Worker binding (`AI`), not a package, and is the optional listing draft the plan names. It is added to `env.preview` and `env.production` only, not the top-level config: a local run (Vite, Playwright, vitest) then has no AI binding and never needs a Cloudflare login, and the draft button answers 503 "Workers AI is not set up". `Env.AI` is declared optional in `src/worker/env.d.ts`. `wrangler deploy --dry-run` for both environments lists `env.AI`. Model `@cf/meta/llama-3.1-8b-instruct`, text in, JSON out (title, description); prose answers are accepted as the description. Tags are stripped and lengths capped. The draft is returned to the form; nothing is stored or published until the operator saves, and a product made from it is a draft (CT-03). The AQ-03 base-URL rule is about HTTP services; a binding has none, so tests pass a stand-in `AI` object.
  - Margin worksheet formulas are the BUSINESS_NOTES Section 3 ones. Money is integers; fee and reserve rates are basis points (default 290 bp plus 30 cents, and 400 bp), rounded to the nearest cent per line. Break-even price is the lowest price whose contribution is not negative, found by formula then stepped by single cents so rounding never leaves it one cent off. Warning thresholds are product-judgement defaults, easy to change: a contribution at or below zero is an error; a share of price under 30%, a contribution under $15 (about what one cold ad purchase costs, per Section 1) and a break-even ROAS above 3 are warnings; with a CAC set, a negative profit per order is a warning.
  - Candidate lists (samples, rubric scores, checklist, photo files) are JSON text columns validated by the shared Zod schema on every write, the same approach as `adapter_config`. Photos are R2 objects under `candidates/<id>/`, served only through `/api/admin/media/candidates/...`; the public media route does not serve them. Converting copies them into the new product's images.
  - Approval gate: only the two non-negotiable checklist items (no plant material; not a copy of a designer toy, licensed character or other brand) block approval and are re-checked at conversion. The other six items are advisory. That split is a judgement call, flagged below.
  - Statuses: idea, researching, sampling, evaluating, approved, rejected, converted (shown as "Product draft made"). `converted` is set only by the convert call.
  - The board is a custom list view (react-admin `List` with columns by status) rather than a grid, with a keyboard-focusable scrolling region. Making it scroll inside its own box on a phone needed a small theme override (`RaLayout` min-width 0), which also stops other admin pages widening the document.
- Files changed:
  - Database: `src/db/schema.ts` (`candidates`), `migrations/0006_sourcing.sql` with its snapshot and journal entry, `src/worker/test/migrate.ts`
  - Shared: `src/shared/pricing/margin.ts`, `src/shared/sourcing/candidate.ts`
  - Worker: `src/worker/admin/candidates.ts`, `src/worker/admin/listing-draft.ts`, `src/worker/admin/api.ts` (route and candidate photos in the admin media route), `src/worker/admin/products.ts` (`saveProduct` exported for conversion), `src/worker/env.d.ts`
  - Client: `src/client/admin/candidates.tsx`, `src/client/admin/AdminApp.tsx` (Sourcing resource, layout override)
  - Config and docs: `wrangler.jsonc` (`ai` in both environments), `.docs/DEPLOY.md` (one bullet on Workers AI), `.docs/handoff.md`
  - Tests: `src/shared/pricing/margin.test.ts`, `src/worker/admin/sourcing.test.ts`, `src/shared/wrangler-config.test.ts`, `e2e/sourcing.spec.ts`, `e2e/evidence.spec.ts`
  - Evidence: `.docs/evidence/08-sourcing/*.png`
- Behavior implemented:
  - Back office, Sourcing: a board of candidates in seven columns with a text, platform and status filter, each card showing platform, rubric average, contribution per order and break-even ROAS. Platforms: Amazon, Instagram, TikTok, Taobao, 1688, AliExpress, RedNote, Alibaba, other.
  - Candidate editor: title, platform, source link (http or https only), status, trend notes, cost lines and selling price (cents), a live margin table with warnings and an optional "what one ad purchase costs" field, a samples log (label, status, tracking, cost, date, note), a five-criterion rubric (0 to 5) with notes, the compliance checklist, photo upload and removal, listing title and description, and the optional AI draft button with a brand-voice choice.
  - Approving is refused (422, shown on the status field) until the two required checklist items are ticked. A candidate that has a product draft cannot be moved back or converted again.
  - "Make a product draft" (approved candidates, after saving): creates a draft product with one variant at the selling price, a vendor offer (priority 0, cost = supplier cost, adapter assisted with the chosen channel by default), optional brand visibility, copies the photos, marks the candidate converted and opens the product editor. All checks (vendor, shipping profile, brands, slug, SKU, offer id) run before anything is written. Going live still hits the publish gate.
- Tests and exact results:
  - `npm run build` — pass. Storefront `main-*.js` 10.69 kB gzip plus the shared chunk 208.82 kB gzip (about 219.5 kB initial JavaScript, unchanged; budget 250 kB); the admin entry is 190.62 kB gzip (was 181.54).
  - `npm run test:unit` — pass, 33 files, 370 tests. client 45, worker 194 (inside workerd; 17 new in `sourcing.test.ts`), shared 131 (13 margin tests including the worked example and both worksheet columns at three CACs; 3 new config tests).
  - `npm run leak-check` — pass; "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 72 passed, 32 skipped (evidence captures, `EVIDENCE=1` only). New: a candidate is created with the worksheet numbers (margin $19.43, ROAS 2.06; a $18 price warns it loses money), approval is refused until the checklist is ticked, it is approved, appears under Approved on the board, is converted, and the product draft and offer exist while the storefront does not show it and publishing is still refused; axe (WCAG 2.2 AA) clean on the form and the board, both viewports.
  - `npm run deploy:preview -- --dry-run` and `npm run deploy:production -- --dry-run` — pass; the bindings include `env.AI`. Nothing was deployed.
- Evidence (demo data only), in `.docs/evidence/08-sourcing/`, each at 390x844 and 1440x900:
  - `demo-board-*.png` — the candidate board across its columns, with margins on the cards and a losing candidate in red
  - `demo-margin-*.png` — the candidate editor's margin table for the worksheet's single item (contribution $19.43, break-even ROAS 2.06) with no warnings
  - `demo-margin-warning-*.png` — a candidate priced at $18: the table and the error that every order loses $1.04, naming the lowest price that breaks even
  - `demo-convert-*.png` — the listing-text fields, the AI draft button and the "Make a product draft" form on an approved candidate
  - `demo-product-draft-*.png` — the product editor after conversion: a draft with the candidate's listing title and description
- Earlier-slice defects fixed: none. (`saveProduct` in `products.ts` was exported, not changed, so conversion uses the same checks as the product editor.)
- Known limitations / follow-ups:
  - The Workers AI draft was tested with a stand-in binding only; it has never run against the real model. It is billed by use. Whether to keep it is the owner's call (DEPLOY.md says how to remove it) — user, at the preview deploy.
  - Approval is gated on two checklist items only; making more of them mandatory, or requiring a received sample, is a product decision — user.
  - Warning thresholds in the margin calculator (30% share, $15 contribution, ROAS above 3) and the 2.9% + 30 cent and 4% defaults are not editable in the screen — Slice 11 if wanted.
  - Amounts in the sourcing form are typed in cents, like the rest of the back office; a dollars input would be friendlier — Slice 11.
  - The margin is one currency throughout (no conversion) and ignores sales tax, as the worksheet does.
  - The simulator screen (AD-02) is still not built; `npm run simulate` and the scenario docs cover it — Slice 11.
  - Photos on a candidate are not shown on the board cards; the back office is still laptop-first (the board scrolls sideways inside its own box on a phone) — Slice 11.
- Status: COMPLETE
- Commit: `feat(slice-08): sourcing pipeline and margin calculator`

## Slice 09 — API vendor adapters and tracking sync — 2026-11-23

- Starting commit: `a8a809dd72fc4c7e438b2d61f57b69042a43ceac` (`feat(slice-08): sourcing pipeline and margin calculator`)
- Working tree at start: clean
- GOAL clauses addressed: OF-03 (CJ and BuckyDrop adapters registered with no workflow change; both run the shared conformance suite), OF-05 (vendor payment waits for the operator unless the vendor has auto-pay on, and the limit caps each payment; see the amendment below), AQ-03 (`CJ_API_BASE` and `BUCKYDROP_API_BASE`, defaulting to the real services, are how tests and the end-to-end run reach stand-in servers), OF-02 (vendor reports become the workflow's own `vendor-confirmed`, `shipped` and `delivered` events), AD-02 (vendor screens show the auto-pay rule; the approval task is answered in the task inbox), AD-03 and AD-04 (the cron trigger is in the config, not in a route; deploys are unchanged), CP-05 (vendor keys are secrets), AQ-01
- Amendment recorded in this commit: `.docs/GOAL.md` gained `OF-05 (clarified)` on 2026-11-23, approved by the user, exactly as given: the auto-pay spending limit caps each payment. With auto-pay on for a vendor, a payment at or below that vendor's limit is made automatically, and a payment above it always waits for operator approval.
- Library research and decisions:
  - No new dependency. Both adapters use `fetch` and Web Crypto only. MD5 (BuckyDrop's signature) is `crypto.subtle.digest("MD5")`, which Workers provide as a non-standard algorithm; a test checks it end to end inside workerd.
  - CJ, from CJ's published API 2.0 reference (developers.cjdropshipping.com): `authentication/getAccessToken` (`apiKey`) and `refreshAccessToken`, a `CJ-Access-Token` header, `shopping/order/createOrderV2` with `payType=3` (create without paying), `shopping/pay/payBalanceV2` (`shipmentOrderId`), and `shopping/order/getOrderDetail` (which accepts our own `orderNumber` or CJ's id; statuses CREATED, UNPAID, PENDING, PROCESSING, UNSHIPPED, SHIPPED, DELIVERED, CANCELLED; `trackNumber`, `trackingProvider`). Tokens last 180 days; the Worker keeps them in D1 (`vendor_tokens`), reuses them, refreshes one inside its last day, asks for a new one with the key only when both are near their end, and gets one new token and tries once more on "authentication failed" (1600001). Busy (1600000) and too-many-requests (1600200) are retried by the workflow step. CJ's pay call needs `shipmentOrderId`, which only the create answer carries, so it is kept in D1 (`vendor_order_data`) under our order key.
  - BuckyDrop, from its OpenAPI v2 reference (solution-api.buckydrop.com/en/api; the page is a Next.js app whose documentation is a JSON document inside the HTML, which is how it was read): every call has `appCode`, `timestamp` (milliseconds, within 5 minutes) and `sign = MD5(appCode + body + timestamp + appSecret)` in the URL; failures come back as HTTP 200 with `success: false` and a `code`. `shop-order/create` keys the order by `partnerOrderNo` (at most 32 characters); a repeat gets `70010136` (already used, so the earlier call went through) or `70010102` (concurrent duplicate). `order/detail`, `logistics/query-info` (tracking) and `shop-order/cancel` are the other calls. The webhook is `{notifyType, notifyBody}` with the same MD5 rule over the raw body, `appCode`, `timestamp` and `sign` in the URL; notifyType 16 (delivery order status), 10 (order status), 17 (payment) are read, others ignored.
  - BuckyDrop has no separate "pay" call for a shop order; BuckyDrop takes payment from the account balance once the order is in. So the operator's approval comes before the order is created: unless the policy allows the payment, the BuckyDrop order is not created at all. CJ is the reverse and keeps BUILD_PLAN's shape: created unpaid, paid after approval.
  - The adapter interface is unchanged except for optional additions: `PlaceOrderRequest.payment` (the vendor's rule and whether the operator approved), `PlaceOrderResult.placed.paidBy`, `VendorStatusUpdate.status: "cancelled"` and `VendorStatusUpdate.vendorOrderRefs` (a webhook is not told which order it is about). The three `placeOrder` results are not changed. An adapter that cannot pay yet answers `needs_operator` with a task of kind `approve_vendor_payment`; approval sends the same request again with `payment.approved` set, so nothing is ever ordered or paid twice (the vendor-side reference for a line is fixed).
  - Auto-pay as decided: per vendor, off by default, limit in cents of a currency (default USD); a payment at or below the limit is automatic, above it waits, and a payment in another currency than the limit's waits. The amount is what the vendor says the order costs (CJ's `orderAmount`), or the offer cost times quantity where the vendor does not say first (BuckyDrop).
  - Workflow: a line waiting for approval is `placed` with `payment_method = 'awaiting_approval'`; the workflow treats it like a hand-placed line (waits until the internal ship-by date for confirmation). The sync turns the vendor's reports into events with a rank (confirmed, shipped, delivered): `vendor-confirmed` once when every API line is confirmed and nothing waits on the operator (with an `operator-resolved` retry first if the order had already fallen to needs-attention, as the assisted flow does), one `shipped` event per line with its tracking, and `delivered` when every API line is. A vendor status is stored only after the events were sent, so a failed send is retried on the next poll.
- Files changed:
  - Database: `src/db/schema.ts` (`vendors.auto_pay`, `auto_pay_limit_cents`, `auto_pay_limit_currency`; `fulfillments.vendor_status`; tables `vendor_tokens`, `vendor_order_data`), `migrations/0007_vendor_apis.sql` with its snapshot and journal entry, `src/worker/test/migrate.ts`
  - Shared: `src/shared/orders/auto-pay.ts` and test, `src/shared/admin/vendor-config.ts` (the CJ and BuckyDrop offer settings), `src/shared/admin/schemas.ts` (vendor auto-pay fields, approval answer, CJ and BuckyDrop offer checks), `src/shared/orders/timeline.ts` (three new event descriptions), `src/shared/wrangler-config.test.ts`
  - Worker: `src/worker/fulfillment/adapters/{cj,buckydrop,http,registry,types}.ts`, `src/worker/fulfillment/{router,sync,webhook}.ts`, `src/worker/workflows/order-workflow.ts` (waits on an approval line like a hand-placed one), `src/worker/admin/{task-actions,vendors}.ts`, `src/worker/index.ts` (`/api/webhooks/buckydrop`, the `scheduled` handler), `src/worker/env.d.ts`
  - Client: `src/client/admin/{tasks,vendors,format}.tsx`/`.ts`
  - Config and scripts: `wrangler.jsonc` (cron trigger `*/30 * * * *` at the top level and in both environments), `vite.config.ts` and `playwright.config.ts` (end-to-end run points the Worker at a made-up CJ server), `vitest.config.ts` (stand-in vendor settings for worker tests; optional sandbox credentials), `scripts/lib/targets.mjs` and `scripts/deploy.test.ts` (a deploy refuses a build with `CJ_API_KEY` or `CJ_API_BASE` baked in)
  - Tests and fixtures: `src/worker/fulfillment/api-adapters.test.ts`, `src/worker/fulfillment/buckydrop-sandbox.test.ts`, `src/worker/test/{conformance,vendor-stand-in}.ts`, `src/worker/orders/orders.test.ts` (uses the shared conformance function), `fixtures/vendor-http/{cj,buckydrop}.json` (recorded-shape answers), `e2e/vendor-api.spec.ts`, `e2e/support/cj-stand-in.mjs`, `e2e/evidence.spec.ts`
  - Docs and evidence: `.docs/DEPLOY.md` (vendor secrets, cron, BuckyDrop callback, how payment approval works), `.docs/GOAL.md` (the amendment), `.docs/evidence/09-vendor-apis/*.png`, `.docs/handoff.md`
- Behavior implemented:
  - An offer whose adapter is `cj` or `buckydrop` is now placed through that vendor's API. CJ: the order is created without payment, and paid from the account balance only when the policy allows it. BuckyDrop: the order is created, which is the payment, only when the policy allows it. A vendor key that is not set raises an operator task ("... is not set up") instead of failing the order; an offer missing its settings raises one too.
  - Vendors have "Pay this vendor automatically" and a limit for each payment (Vendors, edit; the list shows it). With it off, or above the limit, the task inbox shows "May we pay <vendor>?" with the amount and the reason; Approve pays and records the vendor reference, cost and how it was paid (event with the operator's address); Decline pays nothing and puts the line back, so a retry can try another offer.
  - Every 30 minutes the Worker asks CJ and BuckyDrop where each open order is. Confirmation, tracking and delivery reach the workflow as the same events a person or the mock adapter sends, so the customer's status page, emails and the ship-by timer work unchanged. A vendor that cancels opens an operator task.
  - `POST /api/webhooks/buckydrop` checks the signature (400 on a mismatch, 503 with no credentials), looks up the tracking for a "parcel shipped" notice, and answers 200 for notices it has no use for. The cron job finds what a missed notice would have said.
- Tests and exact results:
  - `npm run build` — pass. Storefront `main-*.js` 10.69 kB gzip plus the shared chunk 208.82 kB gzip (about 219.5 kB initial JavaScript, unchanged; budget 250 kB); the admin entry is 191.58 kB gzip (was 190.62). Worker `dist/worker/index.js` 1,716.67 kB, gzip 384.84 kB.
  - `npm run test:unit` — pass, 36 files, 413 passed and 2 skipped (the BuckyDrop sandbox tests, which need credentials). client 45, worker 232 passed and 2 skipped (inside workerd), shared 136. New: auto-pay policy (4); config (cron in every environment, vendor secrets baked into a deploy build refused); 37 in `api-adapters.test.ts`: the conformance suite for CJ and BuckyDrop, each paying automatically and waiting for approval (4), CJ create-without-payment then pay, over-limit and approval, token reuse, refresh and re-auth, busy and refused address, status mapping; BuckyDrop signing, `partnerOrderNo`, `70010136` and `70010102`, nothing created before approval, status, cancel, webhook signature (good, tampered, wrong secret, wrong app code); the router and the admin task (approve, decline, retry after decline, errors), the sync, the webhook route and the cron handler; a real workflow run (approval, confirmation, shipping, delivery) with a made-up CJ server; vendor and offer checks in the admin API.
  - `npm run leak-check` — pass; "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 78 passed, 34 skipped (evidence captures, `EVIDENCE=1` only). New: an order for a CJ vendor waits for approval with nothing paid, then Approve pays it, with axe (WCAG 2.2 AA) clean on the approval page; an auto-pay vendor within its limit is paid without a task; the vendor screen saves the auto-pay rule; both viewports.
  - `npm run deploy:preview -- --dry-run` and `npm run deploy:production -- --dry-run` — pass (exit 0). Nothing was deployed.
  - The BuckyDrop sandbox test (`buckydrop-sandbox.test.ts`) did not run here: `dev.buckydrop.com` does not resolve from this machine ("could not resolve host"), so with the shared sandbox credentials in the shell it failed on the network, not on the code. Without credentials it is skipped, as the plan says. It changes nothing in the sandbox: it asks about and cancels an order that does not exist, which proves the signature is accepted.
  - Before starting, `npm run test:unit` on the clean tree failed one test on each of two runs (`orders.test.ts` once; the lookup rate-limit test in `checkout.test.ts` once, a 60-second window crossed under load), and the failing test passed on its own. Slice 6 recorded the same kind of flake. The final run was green.
- Evidence (demo data only; the vendor server is made up), in `.docs/evidence/09-vendor-apis/`, each at 390x844 and 1440x900:
  - `demo-vendor-auto-pay-off-*.png` — a new vendor: auto-pay off by default
  - `demo-vendor-auto-pay-on-*.png` — the same vendor with auto-pay on and a limit of $25.00 per payment
  - `demo-vendors-list-*.png` — the vendor list with the Auto-pay and limit columns
  - `demo-task-inbox-approval-*.png` — the inbox with the "Approve paying CJ for 1 × Evidence lantern" task
  - `demo-task-approve-payment-*.png` — the approval page: amount, why it waits, Approve and Decline
  - `demo-order-record-paid-*.png` — the order after approval: the CJ order reference, cost and "account balance" as how it was paid
- Earlier-slice defects fixed: none. `orders.test.ts` now imports the conformance function from `src/worker/test/conformance.ts` (moved, not changed) so the new adapters run the same suite, and its "adapter not available" test uses a name no adapter has, because `cj` is now registered.
- Known limitations / follow-ups:
  - Neither adapter has run against a real vendor. CJ has no sandbox. The CJ `payBalanceV2` and order-detail details come from a summarised part of CJ's reference, so they are the least certain (whether the detail answer carries its own shipment id is unknown, which is why it is kept from the create answer), and CJ's cancel call was not verified, so declining leaves an unpaid CJ order at CJ for the operator to delete there. The user's first real check is a preview run against BuckyDrop's sandbox with its shared credentials, and a CJ order left unpaid (auto-pay off) — user, at the preview deploy.
  - BuckyDrop requires a contact phone on every order and checkout does not collect one. The offer's settings take `"contactPhone"` (the store's own number); without it the order carries the placeholder `0000000000`. Whether BuckyDrop accepts a placeholder is unknown until the sandbox is tried; collecting a phone at checkout is a product decision — user.
  - A BuckyDrop shop order needs its product from BuckyDrop's own catalogue (`skuCode`, `spuCode`, `platform`, cost in yuan on the offer). The sandbox's sample products are not orderable (its reference says to add a customized product first), so a full sandbox order was not tried. Amounts are compared with the auto-pay limit in the offer's currency; BuckyDrop's yuan cost is only what is sent, not compared.
  - Declining a payment frees the line, but the workflow only learns at the end of its confirmation window (the internal ship-by date), when the order falls to needs-attention and the operator can retry or refund. Telling the workflow at once needs a new workflow event — Slice 11 if wanted.
  - A mixed order (an API line and a hand-placed line) is confirmed by whichever finishes last, by separate events; the workflow tolerates it, but it was not tested end to end — Slice 11.
  - CJ's own webhook is not used; CJ is polled (the plan says a cron job). BuckyDrop webhook notices for payment, quality inspection and the rest are ignored.
  - The vendor edit form's default react-admin buttons and disabled helper text fail axe colour contrast, as in the earlier admin forms; P-04 covers storefront flows, so the new end-to-end test checks only the approval page — Slice 11 polish if wanted.
  - `DEPLOY.md` says where to set the vendor secrets and the BuckyDrop callback; the real callback and cron have not been seen working — user, at the preview deploy. The smoke test does not call the BuckyDrop webhook (it needs credentials to answer anything but 503) — Slice 11.
- Status: COMPLETE
- Commit: `feat(slice-09): API vendor adapters and tracking sync`

## Slice 10 — after-purchase support — 2026-11-23

- Starting commit: `7bb7ab7b4ebcc36adc41d7c655a087d4cecec112` (`docs: amend goal`)
- Working tree at start: clean
- GOAL clauses addressed: OF-07 (the problem report is proved by order number and email like the status lookup, answers 404 alike for a wrong number, wrong email or another brand, and shares the lookup's rate limit), OF-01 (a support refund is an append-only `order_events` row with the operator as actor; the state machine is untouched), CP-03 (`charge.dispute.created` goes through the same signature-verified, idempotent webhook), CP-05 (`TURNSTILE_SECRET_KEY` is a Wrangler secret), AD-02 (the task inbox answers reports and disputes; a read-only Messages list), AD-01 (the new admin routes and the photo route sit behind the Access check), AQ-01, AQ-02 (browse-to-refund end to end with axe), AQ-03 (`TURNSTILE_API_BASE`, default `https://challenges.cloudflare.com`), NG-02 (no accounts; the order number and email are the proof), P-03, P-04 (axe clean on the report form and the contact page), P-05 (storefront initial JavaScript about 222.8 kB gzip)
- Library research and decisions:
  - No new dependency. Turnstile is checked with `fetch` against `/turnstile/v0/siteverify`; the browser widget is the script from `challenges.cloudflare.com`, loaded only on the Contact page. Cloudflare documents `secret`, `response` and optional `remoteip` as form fields and `{success}` in the answer, which is all that is read.
  - Without `TURNSTILE_SECRET_KEY` the check is skipped only when `APP_ENV` is development or test (same rule as fake payments); otherwise the contact form answers 503 rather than take a message unchecked. A token is required when a secret is set. A Cloudflare outage answers 503 too.
  - A report is allowed only for an order that is `shipped` or `delivered` (before that the customer has the cancel link). One open report per order and three in all, so the form cannot be used to flood the inbox. The photo is optional, at most 5 MB, JPG, PNG or WebP by its bytes (not its name or declared type); SVG is refused because it can carry script. It is stored private in R2 under `issues/<id>/` and read only through `/api/admin/media/issues/...` (Access-guarded, `nosniff`, sandboxing CSP); the public media route does not serve it.
  - The order state machine (OF-01, exhaustively tested) has no refund edge after shipping, and Section 2's lifecycle is the contract, so it is not changed. A support refund, partial refund or reshipment is recorded as events (`refund_issued` with `reason: issue`, `reshipment_ordered`) and the order stays `shipped` or `delivered`; the status page history shows them. Refunds sum the `refund_issued` events, so a full refund returns only what is left and the total can never exceed what was paid.
  - A refund is keyed to the report at Stripe (`refund-issue-<report id>`) and in the event log, so submitting twice, or retrying after a failure that happened after the refund, refunds once. A refund Stripe refuses leaves the task open. A reshipment is arranged with the vendor by the operator by hand (no adapter call, OF-04): recording it (optional carrier and tracking) emails the customer and shows the replacement parcel on the status page.
  - Dispute task: opened once per dispute id with the evidence Stripe asks for already gathered (order, items, ship-to, tracking, shipped and delivery dates, every email sent, refunds, customer reports) as structured data and as a paste-ready text block. Nothing is submitted to Stripe; the operator submits in Stripe's dashboard and closes the task. A dispute for a payment with no order here is logged and answered 200. The webhook to the operator carries no customer details.
  - The contact form stores each message (`contact_messages`) and tells the operator by email and the optional webhook; the webhook gets no name, email or message text. A read-only Messages list in the admin makes the stored copy readable when no operator email is set.
- Files changed:
  - Database: `src/db/schema.ts` (`issue_reports`, `contact_messages`), `migrations/0008_support.sql`, `migrations/meta/0008_snapshot.json`, `migrations/meta/_journal.json`, `src/worker/test/migrate.ts`
  - Shared: `src/shared/support/schemas.ts`, `src/shared/orders/timeline.ts`
  - Worker: `src/worker/support/{api,issues,dispute,contact,turnstile}.ts`, `src/worker/admin/{messages,task-actions,api}.ts`, `src/worker/payments/webhook.ts`, `src/worker/orders/{api,lifecycle}.ts`, `src/worker/notify/templates.tsx` (issue received, reshipment, issue declined; refund wording for a report), `src/worker/env.d.ts`, `src/worker/index.ts`
  - Client: `src/client/support/{api.ts,IssueReport.tsx,ContactForm.tsx}`, `src/client/storefront/pages/{OrderLookup,Policy}.tsx`, `src/client/admin/{tasks,messages,AdminApp,format}`
  - Config and docs: `scripts/lib/targets.mjs` and `scripts/deploy.test.ts` (a deploy refuses a build with the Turnstile secret or base URL baked in), `.docs/DEPLOY.md` (Turnstile settings, the `charge.dispute.created` event), `fixtures/brands/demo*/brand.json` (the Contact page no longer says the form comes later)
  - Tests: `src/worker/support/support.test.ts`, `src/client/support/support.test.tsx`, `src/worker/index.test.ts`, `e2e/support.spec.ts`, `e2e/support/orders.ts`, `e2e/evidence.spec.ts`
  - Evidence: `.docs/evidence/10-support/*.png`
- Behavior implemented:
  - On the status page, an order that has shipped shows "Something wrong with this order?": a reason, a description and an optional photo. Sending it opens one operator task (with a notice to the operator), emails the customer an acknowledgement and adds "You reported a problem" to their history.
  - In the task inbox the operator sees the report and the photo and chooses: refund what is left of the order, refund an amount, send a replacement (optional carrier and tracking), or decline. The customer is emailed each outcome in the brand's name; the operator's note stays internal. Refunds go through Stripe at the configured base URL, or are recorded as fake refunds in fake mode.
  - `charge.dispute.created` opens a "Dispute on <order>: <reason> (answer by <date>)" task with the evidence bundle and a Copy button; the operator closes it after submitting in Stripe. The customer never sees a dispute.
  - The Contact page has a form (name, email, optional order number, message) protected by Turnstile. Messages are listed under Messages in the admin.
- Tests and exact results:
  - `npm run build` — pass. Storefront `main-*.js` 12.56 kB gzip plus the shared chunk 210.27 kB gzip (about 222.8 kB initial JavaScript; budget 250 kB; it was about 219.5 kB); admin entry 192.34 kB gzip. Worker `dist/worker/index.js` 1,747.97 kB, gzip 392.01 kB.
  - `npm run test:unit` — pass, 38 files, 446 passed and 2 skipped (the BuckyDrop sandbox tests, which need credentials). client 52, worker 258 passed and 2 skipped (inside workerd), shared 136. New: 25 worker tests (report: with and without photo, private photo, wrong email or number or brand alike, not-yet-shipped order, text, real photo type and size, open and total limits, rate limit; settling: full refund, partial then remainder and never more than paid, Stripe base URL and amount and key, Stripe refusal then retry without a double refund, reshipment with tracking, decline, bad input; dispute: evidence bundle, duplicate and repeated events, closing the task, operator notices without customer details, unknown payment, bad signature and shape; contact: Turnstile pass, forged and missing token, outage, production without a secret, dev without one, field checks, operator notices, admin list, rate limit), 7 client tests, the 304 regression test, and the deploy-guard changes.
  - `npm run leak-check` — pass; it printed "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 82 passed, 36 skipped (evidence captures, `EVIDENCE=1` only). New: an issue report with a photo, the operator refunds it in the back office, the customer sees the refund (both viewports, axe WCAG 2.2 AA on the report form); the contact form and its message in the operator outbox and the admin (axe clean).
  - `wrangler deploy --dry-run` was not run in this slice: `wrangler.jsonc` did not change.
- Evidence (demo brand only; viewport-sized), in `.docs/evidence/10-support/`, each at 390x844 and 1440x900:
  - `demo-report-form-*.png` — the status page of a shipped order with the problem form filled in and a photo chosen
  - `demo-report-sent-*.png` — the confirmation after sending
  - `demo-task-report-*.png` — the operator's task: what the customer said, the photo, and the settle choices
  - `demo-task-partial-refund-*.png` — the same form with "Refund part of it" and an amount
  - `demo-order-after-refund-*.png` — the customer's history after the refund: reported, then "Refunded $5.00"
  - `demo-contact-form-*.png` — the Contact page with the form
  - The dispute task has no screenshot: a dispute event needs a signed Stripe event, which fake mode cannot receive; the worker tests cover it.
- Earlier-slice defects fixed: yes, one. Every storefront page answered 500 ("Can't modify immutable headers") to a browser that revalidated it with `If-None-Match`, because the assets binding's 304 has headers that cannot be changed once the brand is inlined. This broke any returning visitor and blocked the end-to-end test, which opens the status page twice. `src/worker/index.ts` no longer passes `If-None-Match` or `If-Modified-Since` to the assets binding for pages, so the page is always built whole (it depends on the brand's data, so a bare 304 was wrong anyway). Regression test in `src/worker/index.test.ts`.
- Known limitations / follow-ups:
  - A dispute's evidence is gathered and pasted by the operator; nothing is uploaded to Stripe, and a won or lost dispute (`charge.dispute.closed`) is not tracked — Slice 11 if wanted.
  - A refund after shipping does not change the order's status (no state-machine edge), so an order refunded in full still reads "Shipped" or "Delivered" with a "Refunded" line in its history. A "Refunded" status for these needs an amendment to the lifecycle — user decision, Slice 11 or later.
  - Vendor-side reshipment and refunds from the vendor are not recorded (no cost for the replacement is stored) — Slice 11 / margin reporting after the relay.
  - Photos and contact messages hold personal data and are not yet deleted by any job — the personal data cleanup in Slice 11 must cover `issue_reports` (with `issues/` in R2), `contact_messages` and the evidence in dispute task details.
  - The Slice 11 content security policy must allow `https://challenges.cloudflare.com` for the contact form's script and frame — Slice 11.
  - The Turnstile widget and Cloudflare's check were tested only against a stand-in and a stubbed widget, never the real service: the user's preview check is to set the two keys (DEPLOY.md) and send a message from the Contact page — user, at the preview deploy.
  - The issue form has no challenge (the order number and email are the proof, plus the rate limit); add Turnstile there if abuse appears — Slice 11 if wanted.
  - The Messages screen is read-only and replies are by email; there is no "handled" flag — Slice 11 if wanted. The back office is still built for a laptop at 390 px, as noted in Slice 6.
- Status: COMPLETE
- Commit: `feat(slice-10): after-purchase support`

## Slice 11 — go-live readiness and release review — 2026-11-23

- Starting commit: `f1970f22b1c9fc5c4ff430b8b4db3d2da96c47a3` (`feat(slice-10): after-purchase support`)
- Working tree at start: clean
- GOAL clauses addressed: BT-04 (policy pages follow the brand), P-03 and P-04 (policy pages and every storefront page run under the new policy with axe clean at both viewports), P-05 (a build now fails when the storefront's initial JavaScript passes 250 KB gzipped, or when the storefront page loads a back-office file), CP-01 (the policy lets Stripe's hosted pages and script host work; card data still never touches our code), CP-04 and AD-01 (unchanged; checked by the go-live list), AD-03 (new cron, limiter and observability settings added with no routes), AD-04 (budgets run inside `npm run build`, so CI enforces them; nothing deploys from CI), OF-07 (rate limits), AQ-01 and AQ-02 (full suites with axe), AQ-03 (no new outside service), NG-02 (privacy page promises no accounts; consent gate has no tracker). Amendments: OF-02 cron clause (30-minute tracking poll) is untouched; the new daily cleanup is a second trigger.
- Library research and decisions:
  - No new dependency. The policy is built by hand and sent as a header from the Worker; Zod's own `jitless` switch is used on the client.
  - **Content security policy** (`src/worker/security.ts`): scripts only from this site, Cloudflare Turnstile (`challenges.cloudflare.com`, Slice 10's follow-up) and `js.stripe.com`; no inline script and no `eval` in a build. The brand and structured data are inline JSON, which is data, not script. Styles need `'unsafe-inline'` because Emotion and the brand's first-paint CSS write style elements. Stripe Checkout is a redirect, so only `form-action` and `api.stripe.com` are needed; the frame and script entries are for hosted fields if a later slice embeds them. Under `vite dev`, the policy adds `'unsafe-inline'` and `ws:` for hot reload (switched by `import.meta.env.DEV`); a build never has them. Also on every response: `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS, `X-Frame-Options: DENY`. A route that sets its own policy (the media route's sandbox) keeps it.
  - The end-to-end policy test found one real violation: Zod 4 probes `new Function` to decide whether it may compile validators. The probe is caught, but the browser still reports it as a violation. `src/client/csp-safe.ts` sets `z.config({ jitless: true })` in both client entries (validation unchanged).
  - **Rate limits:** the lookup, report, cancel and contact routes already share `LOOKUP_LIMITER` (10 a minute per address). Added `CHECKOUT_LIMITER` (30 a minute per address) on creating a checkout session, its own namespace in each of the three configs. Admin routes sit behind Access and webhooks behind signatures, so they have no limiter. A missing binding answers 503, as the lookup does.
  - **Personal data cleanup** (`src/worker/privacy/cleanup.ts`, daily cron `17 3 * * *`; the Worker's `scheduled` handler tells it from the 30-minute tracking poll by `controller.cron`). Retention numbers live in one file, `src/shared/privacy/retention.ts`, which the job enforces and the privacy template quotes: contact messages 90 days; settled problem reports and their R2 photos 180 days after settling (photo first, so a failed delete retries next night; open reports are never auto-deleted); finished operator tasks' `detail` and `resolution` (ship-to, order message, dispute evidence) 180 days after done; an order's name, email and delivery address 730 days after the order (set to `redacted`/`{}`; items and totals stay for the accounts, and the status-page lookup can no longer match); the development email outbox 30 days. `order_events` is append-only by trigger and is not touched; it records actions, not addresses.
  - **Policy templates** (`src/shared/brand/policy-templates.ts`): terms, privacy, shipping (one delivery-window bullet per shipping profile, computed from handling plus transit days), returns and contact, written in the markdown subset the storefront renders, with placeholders for the brand name, support address, windows and retention periods. A leftover or unknown placeholder throws. `npm run policies:apply -- <brand dir> --email=<address> [--profiles=<file>]` writes them into a brand pack's `brand.json` and revalidates it. Both demo brands were regenerated with it, and a test keeps the fixtures equal to the template output. The templates are starting points, not legal advice (said in the file and in GO_LIVE.md).
  - **Consent gate** (`src/client/consent/consent.tsx`): `ConsentProvider`, `ConsentGate` and `ConsentBanner`, mounted in `App`. A gate renders its children only after the visitor answers yes; the banner (no thanks / yes, equal weight, linking the privacy page) appears only while a gate is waiting, so today, with no tracker, nothing is shown. The answer is kept per brand in `localStorage`; blocked storage counts as no answer.
  - **Observability:** `observability: { enabled: true, head_sampling_rate: 1 }` in the base config and both environments.
  - **D1 backups:** Time Travel commands and limits, with what it does not cover (R2), are in `.docs/GO_LIVE.md` section 3. Nothing to switch on.
  - **Performance budgets** (`scripts/budgets.mjs`, `npm run budgets`, now the last step of `npm run build`): storefront initial JavaScript (the entry script and every module the page preloads) at most 250 KB gzipped (1 KB = 1000 bytes, P-05); the storefront page must not load any back-office file; admin initial JavaScript at most 450 KB (it shares the 210 KB schema chunk, so its own bundle is about 190 KB); Worker bundle at most 750 KB gzipped. Current: 221.6 / 399.4 / 392.2 KB.
  - `wrangler types` was rerun, so `worker-configuration.d.ts` has `CHECKOUT_LIMITER` and now also the generated `AI` and per-environment types.
- Files changed:
  - Worker: `src/worker/security.ts`, `src/worker/rate-limit.ts`, `src/worker/privacy/cleanup.ts`, `src/worker/index.ts` (headers middleware, cron dispatch), `src/worker/checkout/api.ts` (limiter)
  - Shared: `src/shared/privacy/retention.ts`, `src/shared/brand/policy-templates.ts`
  - Client: `src/client/consent/consent.tsx`, `src/client/csp-safe.ts`, `src/client/storefront/{App,main}.tsx`, `src/client/admin/main.tsx`
  - Scripts and config: `scripts/budgets.mjs`, `scripts/policies-apply.mjs`, `package.json` (`budgets`, `policies:apply`, `build`), `wrangler.jsonc`, `worker-configuration.d.ts`
  - Fixtures: `fixtures/brands/demo/brand.json`, `fixtures/brands/demo-alt/brand.json` (policy pages from the templates)
  - Docs: `.docs/GO_LIVE.md` (new), `.docs/DEPLOY.md`, this entry
  - Tests: `src/worker/privacy/privacy.test.ts`, `src/shared/brand/policy-templates.test.ts`, `src/shared/wrangler-config.test.ts`, `src/client/consent/consent.test.tsx`, `scripts/budgets.test.ts`, `e2e/golive.spec.ts`, `e2e/evidence.spec.ts`
  - Evidence: `.docs/evidence/11-go-live/*.png`
- Behavior implemented:
  - Every page and API answer carries the security headers; every page carries the content security policy. The storefront, the cart and the back office run under it with no violation.
  - The shipping, privacy, terms, returns and contact pages of both demo brands now come from the templates: honest US-only and duties-included wording, delivery windows per shipping profile, the late-shipment promise, how to report a problem, and how long each kind of personal data is kept.
  - Each night the Worker deletes personal data past its retention period (messages, settled reports and photos, finished task details, old orders' contact details) and logs one summary line.
  - Creating a checkout session is rate-limited per client.
  - A build fails if it breaks a performance budget.
  - `.docs/GO_LIVE.md`: a checklist for before anything is live, the hardening to verify, D1 Time Travel, Stripe live activation, the first real order (a $1.00 item plus the flat shipping rate) and its refund, and the sign-off.
- Tests and exact results:
  - `npm run build` — pass (typecheck, build, budgets). Storefront initial JavaScript 221.6 KB of 250 KB gzipped (entry 12.6 kB plus shared chunk 210.3 kB); admin initial 399.4 KB of 450 KB; Worker 392.2 KB of 750 KB gzipped.
  - `npm run test:unit` — pass, 42 files, 475 passed and 2 skipped (the BuckyDrop sandbox tests, which need credentials). client 56, worker 269 passed and 2 skipped (inside workerd), shared 150. New: 29 tests (cleanup of each kind of data and what it leaves alone, the cron dispatch, security headers and the policy's directives, the checkout limit and a missing binding; the templates, their windows, retention numbers and fixture sync; the consent gate; the budget check; the config).
  - `npm run leak-check` — pass; it printed "skipped (private/denylist.txt is absent)", as expected here.
  - `npm run test:e2e` — pass, 96 passed, 44 skipped (evidence captures, `EVIDENCE=1` only). New: per demo brand, the headers on a page and the API; the storefront, the cart and all policy pages under the policy with no `securitypolicyviolation` and no consent banner; every policy page axe-clean (WCAG 2.2 AA) with the delivery windows and retention shown; the back office loads under the policy with no violation. Run at both viewports.
  - `npm run deploy:preview -- --dry-run` and `npm run deploy:production -- --dry-run` — pass (the config changed); both list `CHECKOUT_LIMITER`.
- Evidence (demo brands only; viewport-sized), in `.docs/evidence/11-go-live/`, each at 390x844 and 1440x900:
  - `demo-shipping-policy-*.png`, `demo-alt-shipping-policy-*.png` — the Shipping page from the template, with a delivery window per shipping profile
  - `demo-privacy-policy-*.png`, `demo-alt-privacy-policy-*.png` — the Privacy page: what is collected, no trackers, and the retention periods
  - The consent banner has no screenshot: no tracker exists, so it is never shown; unit tests cover it.
- Earlier-slice defects fixed: none
- Known limitations / follow-ups:
  - The policy templates are not legal advice; the owner has them read before real sales (GO_LIVE.md section 1) — user, before go-live.
  - The cleanup was tested against the local database, not a deployed one; confirm the `personal data cleanup` log line after the first night on the preview — user, at the preview deploy.
  - `order_events` and `webhook_events` are never cleaned (append-only, no addresses); Stripe keeps its own copy of what was paid and the customer's details, under its own policy.
  - The content security policy was exercised in a real browser against the local preview only. Stripe's hosted page is a full redirect and is not subject to it, and the Turnstile widget was never loaded for real; the user's preview check (GO_LIVE.md section 1) covers the Contact page.
  - A deleted order's "Order lookup" no longer matches, so a customer asking after two years gets "not found"; support can still find the order by number in the admin.
  - Style sources still allow `'unsafe-inline'` (Emotion). A nonce for styles would need the Worker to inject one into the page and Emotion to read it — later, if wanted.
  - A disputes-closed webhook, a "Refunded" order status after shipping, vendor-side refund costs and a "handled" flag for contact messages (Slice 10 notes) were not added: each needs a product decision or an amendment — user, after the relay.
  - The admin's layout at 390 px (Slice 6 note) is unchanged.
- Status: COMPLETE
- Commit: `feat(slice-11): go-live readiness and release review`
