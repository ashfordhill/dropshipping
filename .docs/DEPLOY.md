# Deploying the storefront (private preview, then production)

Everything here runs from the owner's machine. CI only builds and tests (AD-04). This file uses placeholders; the real
domain, brand name, account ids and secrets never go into a tracked file, a commit, or a screenshot.

Placeholders: `<preview-domain>`, `<production-domain>`, `<sending-domain>`, `<team>` (the Cloudflare Zero Trust team
name), `<brand-slug>`, `<database-id>`.

## How the two environments work

`wrangler.jsonc` defines two deployed environments next to the local defaults:

| | `preview` | `production` |
| --- | --- | --- |
| Worker | `storefront-preview` | `storefront-production` |
| D1 database | `storefront-preview` | `storefront-production` |
| R2 bucket | `storefront-media-preview` | `storefront-media-production` |
| Workflow | `order-workflow-preview` | `order-workflow-production` |
| Stripe keys | test (`sk_test_...`) | live (`sk_live_...`) |

- Both run in production mode: no `?brand=` override, no fake payments, no development routes, no email outbox.
- Neither has routes, and `workers_dev` and preview URLs are off (AD-03). Until you attach a domain (step 6) the Worker
  has no public address.
- Wrangler does not inherit bindings, so each environment lists its own. Keep the two blocks in step when a binding is added.
- Both also bind Workers AI (`AI`), used only by the optional "Draft the listing with AI" button on a sourcing candidate. It returns text for the operator to edit and never publishes anything. Workers AI is billed by use; if you would rather not have it, remove the `ai` line from both environment blocks and the button answers that AI is not set up.
- Both also run a cron trigger every 30 minutes (`*/30 * * * *`). It asks the API vendors (CJ and BuckyDrop) where each open order is and passes tracking to the order's workflow. Nothing is paid by it. Wrangler does not inherit triggers either, so each environment block repeats it.
- Slice 11 adds a second cron trigger, daily at 03:17 UTC (`17 3 * * *`). It deletes personal data past its retention period (contact messages, settled problem reports and their photos, finished task details, and old orders' name, email and address; see `src/shared/privacy/retention.ts`). Both environments also have Workers observability on, and a second rate limiter, `CHECKOUT_LIMITER`, on creating checkout sessions.
- Always pass `-c wrangler.jsonc --env <name>` to Wrangler commands you type yourself. A build leaves a generated config for
  one environment in `dist/worker/`, and Wrangler would otherwise pick that one up. The npm scripts below already do this.

Preview is the private trial: put the whole site behind Cloudflare Access, use Stripe test mode, and place test orders.

## 0. Before you start

- A Cloudflare account on the Workers Paid plan (Workflows and Email Sending need it), with `<preview-domain>` and
  `<sending-domain>` zones in it. Cloudflare Email Sending is in public beta; the dashboard wording may differ from below.
- `npx wrangler login` (opens a browser). No token is stored in the repo.
- A Stripe account. Preview uses test mode.
- Your brand pack in `private/brands/<brand-slug>/` (`brand.json` plus its logo and favicon). Its `hostnames` must list
  `<preview-domain>` while you preview, and `<production-domain>` for production.

## 1. Create the database and bucket

Do this once per environment (shown for `preview`; repeat with `production`).

```bash
npx wrangler d1 create storefront-preview
npx wrangler r2 bucket create storefront-media-preview
```

`d1 create` prints a `database_id`. Paste it over the placeholder in `wrangler.jsonc`, under
`env.preview.d1_databases[0].database_id` (and later `env.production`). This edit stays on your machine:

```bash
git update-index --skip-worktree wrangler.jsonc   # keeps the local id out of commits; undo with --no-skip-worktree
```

The deploy and migrate scripts refuse to run while an environment still has the placeholder id. The Workflow and the
rate limiter are created by the first deploy; nothing to create by hand.

## 2. Run the migrations

```bash
npm run db:migrate:remote -- preview
```

Re-run it after any slice that adds a migration, before deploying that slice's code. Production asks you to type
`production` first.

## 3. Push the brand

```bash
npm run brand:push -- private/brands/<brand-slug> --remote --env=preview --dry-run   # checks the pack, uploads nothing
npm run brand:push -- private/brands/<brand-slug> --remote --env=preview
```

This validates `brand.json`, writes the `brands` row to the environment's D1 database, and uploads the logo and favicon
to its R2 bucket. Products are added in the back office (`/admin`), not pushed. Nothing here is committed.

## 4. Deploy

```bash
npm run deploy:preview -- --dry-run   # builds and runs `wrangler deploy --dry-run`; uploads nothing
npm run deploy:preview
```

The script ignores `APP_ENV`, `PAYMENTS_MODE` and `OPERATOR_EMAIL` if they are set in your shell, builds with
`CLOUDFLARE_ENV=preview`, checks that the built Worker is production-mode with no routes, then runs `wrangler deploy`.
`npm run deploy:production` does the same for production and first asks you to type `production`. A script cannot answer
that for you: without a terminal it refuses unless you pass `-- --yes`.

## 5. Set the secrets and settings

Set each with `npx wrangler secret put <NAME> -c wrangler.jsonc --env preview` (it prompts for the value; nothing lands in
shell history). Real values never go in `wrangler.jsonc` or `.dev.vars` for a deployed Worker.

| Name | Value | Needed for |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | `sk_test_...` on preview, `sk_live_...` on production | Checkout sessions, refunds |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` from step 8 | Webhook signature check |
| `EMAIL_FROM` | `orders@<sending-domain>` | Customer and operator email |
| `OPERATOR_EMAIL` | where operator-task notices go | Task notifications |
| `OPERATOR_WEBHOOK_URL` | optional chat webhook URL | Task notifications by webhook |
| `CJ_API_KEY` | your CJdropshipping API key | The `cj` adapter (the Worker swaps it for tokens and keeps those in D1) |
| `BUCKYDROP_APP_CODE` | the `appCode` BuckyDrop assigns you | The `buckydrop` adapter and its webhook |
| `BUCKYDROP_APP_SECRET` | the matching `appSecret` | Signing requests; checking the webhook |
| `BUCKYDROP_API_BASE` | optional: `https://dev.buckydrop.com` for BuckyDrop's sandbox | Defaults to the live gateway, `https://bdopenapi.buckydrop.com` |
| `TURNSTILE_SECRET_KEY` | the secret key of a Turnstile widget (Cloudflare dashboard, Turnstile) | Checking the contact form's challenge |
| `TURNSTILE_SITE_KEY` | the same widget's public site key (a plain setting in the dashboard, not a secret) | Showing the challenge on the contact form |
| `ACCESS_TEAM_DOMAIN` | `<team>.cloudflareaccess.com` | Access token check |
| `ACCESS_AUD` | the Access application's audience tag (step 7) | Access token check |

The vendor keys are only needed once an offer uses that adapter. Without them an order for such an offer raises an operator
task ("... is not set up") instead of failing. Use BuckyDrop's sandbox gateway and its shared sandbox credentials on
preview; live credentials come from your BuckyDrop developer console, after approval. CJ has no sandbox, so a CJ offer
on preview creates a real, unpaid CJ order: leave auto-pay off for that vendor.

**Paying vendors (OF-05).** Every vendor payment waits for your approval in the task inbox unless you switch on
"Pay this vendor automatically" for that vendor (Vendors, edit). Its limit caps each payment: a payment at or below it is
paid automatically, and one above it always asks you. Both adapters hold the payment until then; BuckyDrop's order is not
even created before approval, because creating it is what spends the money.

**Contact form (Turnstile).** Create a Turnstile widget for each storefront domain (Cloudflare dashboard, Turnstile) and set
its secret and site key as above. A deployed Worker with no `TURNSTILE_SECRET_KEY` refuses contact messages (503) rather than
take them unchecked; only local and test runs go without. The order-issue form on the status page has no challenge: an
order number and its email prove the customer, and it shares the order lookup's rate limit.

Until `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set, `/admin` and `/api/admin` answer 503: closed, by design (AD-01).
Secrets survive redeploys. Setting one does not need a redeploy.

## 6. Attach the domain (dashboard only)

Cloudflare dashboard, Workers & Pages, the `storefront-preview` Worker, Settings, Domains & Routes, Add, Custom domain,
`<preview-domain>`. Do not add `routes` to `wrangler.jsonc`: the config must stay route-free, and with no routes in the
file Wrangler leaves dashboard-attached domains alone. Do the same for `<production-domain>` on `storefront-production`.

## 7. Cloudflare Access

Zero Trust dashboard, Access, Applications, Add, Self-hosted. Create two applications for each environment. The more
specific path wins, so the webhook bypass beats the broad rule.

1. **The site.**
   - Preview: destination `<preview-domain>` with no path (the whole site), so nobody outside the allow list sees it.
   - Production: two destinations, `<production-domain>/admin*` and `<production-domain>/api/admin*`. The public store stays open.
   - Policy: Allow, include the owner's and operator's email addresses.
   - Copy the application's **Audience (AUD) tag** into the `ACCESS_AUD` secret (step 5).
2. **The webhook bypass.** A second application with destination `<preview-domain>/api/webhooks/*` and one policy:
   action **Bypass**, include Everyone. Stripe cannot log in to Access; the Worker verifies Stripe's signature instead
   (CP-03). Without this bypass every Stripe delivery is turned away and no order is created.
3. **A service token for the smoke test (optional, preview only).** Access, Service auth, create a token, and add a
   `Service Auth` policy to the preview site application. Keep the id and secret in your shell only.

The Worker checks the Access token itself as well (AD-01), so a missing policy leaves `/admin` closed rather than open.

## 8. Stripe test webhook

Stripe dashboard in **test mode**, Developers, Webhooks, Add endpoint:

- URL: `https://<preview-domain>/api/webhooks/stripe`
- Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `charge.dispute.created`
  (a dispute opens an operator task with the evidence gathered; you submit it in Stripe's dashboard)
- Copy the signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET` (step 5).

For production, repeat in live mode with the production URL and live keys. (`stripe listen` is for a local run only.)

### BuckyDrop callback (only if you use BuckyDrop)

In the BuckyDrop developer console, API Access, set the callback URL to `https://<preview-domain>/api/webhooks/buckydrop`.
It sits under the same Access bypass as the Stripe webhook (step 7), because BuckyDrop cannot log in to Access; the
Worker checks each notice's signature (`MD5(appCode + body + timestamp + appSecret)`) and answers 400 to one that does not
match. Notices only speed things up: the cron job finds the same news if one is missed.

## 9. Email sender DNS

Cloudflare dashboard, Email Sending (public beta), onboard `<sending-domain>`. Add the DNS records it lists (SPF, DKIM and,
if offered, DMARC) in that domain's zone, wait for the domain to show as verified, then set `EMAIL_FROM` to an address on it.
Both Workers send through the `EMAIL` binding; the binding is not tied to one recipient.
The plan names Resend as a fallback behind the `EmailSender` interface; no Resend sender is built yet.

## 10. Smoke test, then the first test order

```bash
ACCESS_CLIENT_ID=... ACCESS_CLIENT_SECRET=... npm run smoke -- https://<preview-domain>
```

(Leave the two variables out if the site is not behind Access.) It is read-only and checks:

- the API health route, the branded home page, `robots.txt` and `sitemap.xml`
- a product page's Open Graph tags and JSON-LD (skipped while the catalog is empty)
- an unsigned call to the Stripe webhook is refused with 400, which proves the bypass works and the secret is set
- `/api/dev/*` is off, and `/admin/` and `/api/admin/*` stay closed without an Access token

It exits non-zero when any check fails. Run it against a local preview too (`npm run build`, `npm run preview`, then
`npm run smoke -- http://127.0.0.1:4173`). The webhook check needs `STRIPE_WEBHOOK_SECRET` in a `.dev.vars` file inside
`dist/worker/` for a local run (gitignored).

Then place a Stripe test-mode order: add a product in `/admin`, buy it with card `4242 4242 4242 4242`, and follow the
order through the operator task and the status page. Nothing is bought from a real vendor unless an operator does it by hand.

## Updating and going to production

1. `npm run db:migrate:remote -- <env>`, then `npm run deploy:<env>`, then `npm run smoke -- <url>`.
2. For production, repeat steps 1 to 9 with `production` and live keys, after `.docs/GO_LIVE.md` is worked through.
3. Roll back with the dashboard's Deployments tab (Workers & Pages, the Worker, Deployments). Migrations do not roll back;
   D1 Time Travel can restore the database (`.docs/GO_LIVE.md`, section 3).
