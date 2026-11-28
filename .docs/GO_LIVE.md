# Go-live checklist

Work through this after the private preview has taken a Stripe test-mode order through an assisted vendor (see
`.docs/DEPLOY.md`, step 10). Nothing here is done by an agent: each step is yours, on your own machine and in the
Stripe and Cloudflare dashboards. Use the placeholders `<production-domain>` and `<brand-slug>`; keep the real values
in `private/` and in Cloudflare.

Tick each box as you go. The last section is the sign-off.

## 1. Before anything is live

- [ ] **Read what customers will read.** Open the five policy pages (terms, privacy, shipping, returns, contact) on the
      preview. They come from templates (`src/shared/brand/policy-templates.ts`); fill a brand pack's pages with
      `npm run policies:apply -- private/brands/<brand-slug> --email=<support address> --profiles=<shipping profiles json>`
      and edit the result. They are starting points, not legal advice: have them reviewed before real sales.
- [ ] **The delivery windows are true.** The shipping page lists a window per shipping profile. Check each against what
      your vendors' shipping lines really take (samples first, `.docs/BUSINESS_NOTES.md` Section 5, "Sourcing and vendors").
- [ ] **The privacy page matches what runs.** It says there are no advertising or analytics trackers. If you add one
      (a later improvement), wrap it in the consent gate (`ConsentGate`, `src/client/consent/consent.tsx`) so nothing
      runs before the visitor says yes, and update the page.
- [ ] **Retention is as you want it.** The numbers live in `src/shared/privacy/retention.ts` (contact messages 90
      days, settled problem reports and their photos 180 days, finished task details 180 days, an order's name, email
      and address 730 days). The daily cleanup job enforces them and the privacy page quotes them; change both
      together by changing that one file.
- [ ] **Per-product compliance** (`.docs/BUSINESS_NOTES.md` Section 5): every live product has its compliance data,
      a CPC where it is for ages 12 and under, and no seeds, soil or plants. The publish gate enforces this; check it
      anyway.
- [ ] **Support inbox works.** The address on the contact page receives mail, and `OPERATOR_EMAIL` (and the optional
      `OPERATOR_WEBHOOK_URL`) tell you about new tasks. Send a test message from the Contact page.
- [ ] **Turnstile keys are set** (`DEPLOY.md` step 5) and a real message from the Contact page reaches the admin's
      Messages list. This is the one place the real Turnstile service has never been exercised by a test.

## 2. Hardening that is already in the code (verify, do not build)

- [ ] **Content security policy.** Every page comes with `Content-Security-Policy`: scripts only from the site, Cloudflare
      Turnstile and Stripe's script host; no inline script and no `eval`. Check the live site:
      `curl -sI https://<production-domain>/ | grep -i -E "content-security|strict-transport|x-frame|nosniff"`.
      Open the site with the browser console visible; there should be no policy errors on the home page, a product,
      the cart, the contact page and the order status page.
- [ ] **Rate limits.** The order lookup, problem report, cancel links and contact form share a limit of 10 requests a
      minute per address; creating a checkout session is limited to 30 a minute per address. Both are in
      `wrangler.jsonc` (`ratelimits`); the preview and production environments each have their own.
- [ ] **Webhooks.** `/api/webhooks/*` is the only path with an Access bypass. `npm run smoke -- https://<production-domain>`
      checks that an unsigned call is refused and that `/admin/` and `/api/admin/*` stay closed.
- [ ] **Observability.** Workers logs and traces are on (`observability` in `wrangler.jsonc`). In the Cloudflare
      dashboard, Workers & Pages, the Worker, Observability: after the first requests you can see them. Look here
      first when an order is stuck. The cleanup and the tracking sync write one log line per run
      (`personal data cleanup`, `tracking sync`).
- [ ] **The daily cleanup runs.** The Worker's cron triggers are `*/30 * * * *` (vendor tracking) and `17 3 * * *`
      (personal data cleanup, 03:17 UTC). After the first night, find the `personal data cleanup` log line in
      Observability.
- [ ] **Performance budgets.** `npm run build` ends with `npm run budgets`, which fails the build if the storefront's
      initial JavaScript passes 250 KB gzipped, if the storefront page loads any back-office file, or if the Worker
      bundle passes 750 KB gzipped. Run it on the commit you deploy.

## 3. Backups: D1 Time Travel

D1 keeps a continuous history of each database. On the Workers Paid plan you can restore to any minute in the last 30
days (7 days on the free plan); nothing needs switching on. Everything below uses the environment's own config:

```bash
# Where is the database now? Prints the current bookmark.
npx wrangler d1 time-travel info storefront-production -c wrangler.jsonc --env production

# Note the bookmark BEFORE a risky step (a migration, a bulk edit).
# Restore to a time (UTC) or a bookmark. This rewrites the live database in place.
npx wrangler d1 time-travel restore storefront-production -c wrangler.jsonc --env production --timestamp=2027-03-01T03:00:00Z
```

- [ ] Run `time-travel info` once on the production database and write the bookmark down, so you know the command works.
- [ ] A restore prints the bookmark from just before it, so a restore can itself be undone.
- [ ] Time Travel covers D1 only. Product images, brand assets and customers' problem-report photos are in R2 and are
      not restored by it. Keep the originals of your brand pack and product photos (in `private/`, backed up).
- [ ] Before a migration on production, also take a file copy:
      `npx wrangler d1 export storefront-production -c wrangler.jsonc --env production --remote --output=<a private folder>/pre-migration.sql`.
      The export holds customer data: keep it out of the repository and delete it when the migration is safe.
- [ ] An order's Stripe record is the other source of truth for what was paid; a restore never changes Stripe.

## 4. Stripe live activation

Do this in the Stripe dashboard, switching off test mode. Stripe reviews new accounts and may hold reserves or delay
the first payouts; keep cash on hand for paying vendors (`.docs/BUSINESS_NOTES.md` Section 2.5).

- [ ] **Account details complete.** Business type, the person responsible, bank account and identity checks. Use the
      real details; they never go in this repository.
- [ ] **The public site is ready for review.** Stripe asks for a reachable website with product details, the policies
      above and contact information. Attach `<production-domain>` first (`DEPLOY.md` step 6), keep Cloudflare Access off
      the storefront paths customers use (the admin stays behind Access), and make sure Stripe's reviewer can open the
      pages.
- [ ] **Business description is honest.** State that you sell curated products shipped from overseas suppliers with
      tracked, duties-paid delivery, and give the real delivery windows. Dropshipping is allowed; misdescribing it is not.
- [ ] **Statement descriptor** is one customers will recognise (the brand's `statementDescriptorSuffix` is added by the
      store at checkout).
- [ ] **Live keys as secrets**, on the production environment only:
      `npx wrangler secret put STRIPE_SECRET_KEY -c wrangler.jsonc --env production` and likewise `STRIPE_WEBHOOK_SECRET`.
      Never paste a key into a file, a chat or a commit.
- [ ] **Live webhook.** In live mode add `https://<production-domain>/api/webhooks/stripe` with the same four events as
      the test endpoint (`DEPLOY.md` step 8) and put its signing secret in `STRIPE_WEBHOOK_SECRET`.
- [ ] **Production is in the right mode.** `PAYMENTS_MODE` is `stripe` and `APP_ENV` is `production` in the
      `production` block of `wrangler.jsonc` (a test checks this; the Worker also refuses fake payments in production).
- [ ] **Disputes.** The webhook's `charge.dispute.created` opens a task with the evidence gathered. Know where to submit
      it: Stripe dashboard, Disputes. Respond before the "answer by" date shown in the task.
- [ ] **Radar and payout schedule** reviewed. Start with the default payout schedule.
- [ ] `npm run db:migrate:remote -- production`, `npm run deploy:production`, then
      `npm run smoke -- https://<production-domain>`. All checks pass.

## 5. The first real order, and its refund

The point is to prove the whole live path with a small, real charge before any customer does.

1. In `/admin` (Products), create a product named like "Order test" with one variant priced **$1.00**, with its
   compliance data filled in (an adult-age gadget with no batteries, magnets or small parts is simplest), a
   shipping profile, a vendor offer through an assisted vendor, and visibility for the brand. Publish it.
2. On the live site, add it to the cart and check out with your own real card. The total is the $1.00 item plus the
   standard shipping rate shown at checkout (flat rate; it is free only above the free-shipping threshold), so expect
   a few dollars in all.
3. Confirm each step happened:
   - [ ] The Stripe dashboard (live mode) shows the payment and the webhook delivery succeeded (200).
   - [ ] One order appears in `/admin` under Orders with the brand's order prefix, and exactly one confirmation email
         arrives from the brand's sender address (not in spam; check the email DNS in `DEPLOY.md` step 9).
   - [ ] The operator task appears in the inbox, and the operator email or webhook notified you.
   - [ ] The order status page finds the order with its number and email.
4. **Refund it.** In `/admin`, open the order and use "Refund the whole order".
   - [ ] The refund shows in Stripe, the customer email (yours) arrives, and the order history shows it.
   - [ ] Close or cancel the vendor task so nothing is actually bought from a supplier. If you ordered the sample by
         hand, record it as a cost and note it.
5. **Retire the test product** (Products, status Retired) so it never shows to customers.
6. Look in Observability for errors from the whole sequence.

## 6. Sign-off

- [ ] Every box above is ticked, or you have written down why not.
- [ ] `npm run build`, `npm run test:unit`, `npm run test:e2e` and `npm run leak-check` pass on the commit you deployed.
- [ ] `git ls-files` shows nothing from `private/`.
- [ ] You have read every scenario timeline in `.docs/scenarios/`.
- [ ] A calendar reminder is set to check the first week's orders, late-shipment notices and disputes daily.
