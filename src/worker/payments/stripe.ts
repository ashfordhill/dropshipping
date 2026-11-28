import Stripe from "stripe";
import type { BrandConfig } from "../../shared/brand/schema.ts";

// CP-01: checkout is Stripe-hosted only. Card data never reaches this code; we create a session and
// send the shopper to Stripe's page. AQ-03: the API base URL is configuration and defaults to the
// real service, so a test can point it at a stand-in.

export const DEFAULT_STRIPE_API_BASE = "https://api.stripe.com";
export const SESSION_LIFETIME_SECONDS = 30 * 60;

export class PaymentsConfigError extends Error {}

export function stripeClient(env: { STRIPE_SECRET_KEY?: string; STRIPE_API_BASE?: string }): Stripe {
  const key = env.STRIPE_SECRET_KEY;
  if (!key) throw new PaymentsConfigError("STRIPE_SECRET_KEY is not set");
  const base = new URL(env.STRIPE_API_BASE || DEFAULT_STRIPE_API_BASE);
  const protocol = base.protocol === "http:" ? "http" : "https";
  return new Stripe(key, {
    // Read the global fetch at call time so tests can replace it.
    httpClient: Stripe.createFetchHttpClient((input, init) => fetch(input, init)),
    host: base.hostname,
    port: base.port || (protocol === "http" ? "80" : "443"),
    protocol,
  });
}

/** Signature checks need no API calls, so the key is not required. */
export function stripeForWebhooks(): Stripe {
  return new Stripe("sk_unused_for_webhooks", { httpClient: Stripe.createFetchHttpClient() });
}

/** BT-04: Checkout branding follows the brand. Logos are SVG here and Stripe takes PNG or JPG, so only name, colors, font and corners are sent. */
export function brandingSettings(brand: BrandConfig): Stripe.Checkout.SessionCreateParams.BrandingSettings {
  return {
    display_name: brand.checkout.displayName,
    button_color: brand.checkout.buttonColor,
    background_color: brand.theme.palette.background,
    font_family: brand.checkout.fontFamily,
    border_style: brand.checkout.borderStyle,
  };
}

export interface SessionInput {
  checkoutId: string;
  brand: BrandConfig;
  origin: string;
  /** Extra query string for the return links, e.g. the brand preview parameter outside production. */
  returnQuery: string;
  currency: string;
  lines: { title: string; variantTitle: string; quantity: number; unitPriceCents: number; imageUrl?: string }[];
  shipping: { label: string; amountCents: number };
  deliveryDays: { min: number; max: number };
}

export async function createStripeSession(env: { STRIPE_SECRET_KEY?: string; STRIPE_API_BASE?: string }, input: SessionInput) {
  const stripe = stripeClient(env);
  const currency = input.currency.toLowerCase();
  const q = input.returnQuery ? `&${input.returnQuery}` : "";
  const params: Stripe.Checkout.SessionCreateParams = {
    mode: "payment",
    client_reference_id: input.checkoutId,
    metadata: { checkout_id: input.checkoutId, brand: input.brand.slug },
    line_items: input.lines.map((line) => ({
      quantity: line.quantity,
      price_data: {
        currency,
        unit_amount: line.unitPriceCents,
        product_data: {
          name: line.variantTitle ? `${line.title} (${line.variantTitle})` : line.title,
          ...(line.imageUrl ? { images: [line.imageUrl] } : {}),
        },
      },
    })),
    // CP-02: allowed countries come from the brand's markets (US at launch).
    shipping_address_collection: { allowed_countries: input.brand.markets as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry[] },
    shipping_options: [
      {
        shipping_rate_data: {
          type: "fixed_amount",
          display_name: input.shipping.label,
          fixed_amount: { amount: input.shipping.amountCents, currency },
          ...(input.deliveryDays.max > 0
            ? {
                delivery_estimate: {
                  minimum: { unit: "day" as const, value: input.deliveryDays.min },
                  maximum: { unit: "day" as const, value: input.deliveryDays.max },
                },
              }
            : {}),
        },
      },
    ],
    allow_promotion_codes: true,
    payment_intent_data: { statement_descriptor_suffix: input.brand.statementDescriptorSuffix },
    branding_settings: brandingSettings(input.brand),
    expires_at: Math.floor(Date.now() / 1000) + SESSION_LIFETIME_SECONDS,
    success_url: `${input.origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}${q}`,
    cancel_url: `${input.origin}/cart${input.returnQuery ? `?${input.returnQuery}` : ""}`,
  };
  // The checkout id doubles as the idempotency key, so a retried request cannot open a second session.
  return stripe.checkout.sessions.create(params, { idempotencyKey: `checkout-${input.checkoutId}` });
}
