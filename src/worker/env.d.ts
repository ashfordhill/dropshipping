// Secrets and optional settings. They are not in wrangler.jsonc: secrets live in Wrangler secrets
// and the gitignored .dev.vars (CP-05).
interface Env {
  /** Optional Workers AI binding for the sourcing listing draft. Unset means the draft button answers 503. */
  AI?: Ai;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Base URL of the Stripe API. Defaults to the real service; tests point it at a stand-in (AQ-03). */
  STRIPE_API_BASE?: string;
  /** Sender address for customer emails, on a domain verified for Email Sending. */
  EMAIL_FROM?: string;
  /** Where operator task notifications go by email. Optional; unset means no email. */
  OPERATOR_EMAIL?: string;
  /** Optional secret: a URL that receives a JSON notice for every new operator task. */
  OPERATOR_WEBHOOK_URL?: string;
  /** Cloudflare Access team domain, e.g. `<team>.cloudflareaccess.com` (AD-01). */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's audience tag; the token's `aud` must contain it (AD-01). */
  ACCESS_AUD?: string;
  /** Base URL of the Access team's certificate service. Defaults to https://<ACCESS_TEAM_DOMAIN>; tests point it at a stand-in (AQ-03). */
  ACCESS_BASE_URL?: string;
  /** CJdropshipping API key (a secret). The adapter swaps it for tokens and keeps those in D1. */
  CJ_API_KEY?: string;
  /** Base URL of the CJ API. Defaults to the real service; tests point it at a stand-in (AQ-03). */
  CJ_API_BASE?: string;
  /** BuckyDrop OpenAPI credentials (secrets). The secret also checks the webhook signature. */
  BUCKYDROP_APP_CODE?: string;
  BUCKYDROP_APP_SECRET?: string;
  /** Base URL of the BuckyDrop OpenAPI gateway. Defaults to the live gateway; tests and the sandbox use another (AQ-03). */
  BUCKYDROP_API_BASE?: string;
  /** Cloudflare Turnstile secret (a secret). Checks the contact form's challenge token. */
  TURNSTILE_SECRET_KEY?: string;
  /** The Turnstile site key (public, a plain setting). The contact form's widget uses it. */
  TURNSTILE_SITE_KEY?: string;
  /** Base URL of the Turnstile verification service. Defaults to the real service; tests point it at a stand-in (AQ-03). */
  TURNSTILE_API_BASE?: string;
}
