import { RETENTION_DAYS } from "../privacy/retention.ts";
import type { ShippingProfile } from "../catalog/delivery.ts";

// Slice 11: policy templates, written as brand markdown (the subset src/client/brand/markdown.tsx renders:
// "#" and "##" headings, paragraphs, "- " lists, **bold**). A brand fills the placeholders and the result is
// stored in `BrandConfig.policies`. `npm run policies:apply -- <brand dir>` does that for a brand pack.
//
// These are starting points, not legal advice: the owner has them reviewed before real sales (GO_LIVE.md).
// Placeholders: {{brandName}}, {{supportEmail}}, {{deliveryWindows}} (one bullet per shipping profile),
// and the retention periods, which come from the cleanup job's own numbers.

export interface PolicyValues {
  brandName: string;
  supportEmail: string;
  shippingProfiles: ShippingProfile[];
}

const terms = `# Terms of sale

These terms apply to every order placed with {{brandName}}. By placing an order you agree to them.

## Who we sell to

- We sell to addresses in the United States.
- You must be 18 or older, or have a parent or guardian's permission, to place an order.

## Prices and payment

- Prices are in US dollars and are calculated on our server at checkout. The total you see before paying is the total you pay.
- Prices include import duties, so there is nothing to pay when the parcel arrives. Shipping is shown before you pay.
- Payment is taken by Stripe on its own hosted page. We never see or store your card details.

## Your order

- An order is accepted when we send the confirmation email. If an item cannot be supplied we tell you and refund it in full.
- Product pages show the age grade, battery and small-part information we hold for each item. Please read it before you buy, and keep small parts away from young children.

## If something goes wrong

- Delivery, returns and refunds are covered on the shipping and returns pages, which are part of these terms.
- Questions about an order: {{supportEmail}}.
`;

const privacy = `# Privacy

This page explains what {{brandName}} collects when you shop, why, and how long we keep it.

## What we collect

- **Order details:** your name, email address and delivery address, and what you bought. We need them to take payment, ship the order and keep you informed.
- **Messages and problem reports:** what you write to us through the contact form or the order status page, and any photo you attach.
- **Payment:** handled by Stripe. We receive the fact that you paid and the amount, never your card number.
- **Spam protection:** the contact form uses Cloudflare Turnstile, which checks that a visitor is a person.

## What we do not do

- We do not run advertising or analytics trackers on this site. If that changes, we will ask for your consent first and this page will say so.
- We do not sell your personal data.

## Who sees it

- Stripe, to take payment.
- Our suppliers and carriers, who receive your name, delivery address and, for the carrier, a phone number or email only when they require it to deliver.
- Our email provider, which sends our messages to you.

## How long we keep it

- Contact messages: {{contactDays}} days.
- Problem reports and their photos: {{issueDays}} days after we settle them.
- Details copied into a finished support task: {{taskDays}} days after it is done.
- Your name, email and delivery address on an order: {{orderDays}} days after you order. We keep the order's items and totals for our accounts.

## Your choices

- Ask us for a copy of your data, or to delete it sooner, at {{supportEmail}}. We may keep what the law requires us to keep.
`;

const shipping = `# Shipping

Orders ship from our suppliers to addresses in the United States. Import duties are included in the price.

## Delivery windows

The window counts calendar days from the day you order, and includes preparing the parcel and transit:

{{deliveryWindows}}

Each product page shows the window for that product. Windows are estimates, not guarantees, except for the ship-by date below.

## Tracking

- You get a shipping email with tracking as soon as the parcel is handed to the carrier.
- You can also look up your order at any time with your order number and email address.

## If we are late

- If we cannot ship by the date we promised, we email you before that date with a new date and a link to cancel for a full refund.
- If you do nothing, the order stays open for the new date. If the new date is more than 30 days away, or we miss it too, we ask you to confirm you still want to wait. If you do not, we cancel and refund the order.
`;

const returns = `# Returns

If something is not right, tell us. We would rather fix it than argue about it.

## Problems with an order

- Use "Something wrong with this order?" on the order status page once your order has shipped, or write to {{supportEmail}}. A photo helps.
- We will offer a refund, a partial refund or a replacement. For lower-priced items we do not ask you to post anything back.

## Cancelling

- You can cancel for a full refund until the order ships. Write to {{supportEmail}} with your order number.
- If an order is late, the email we send includes a one-click cancel link.

## Refunds

- Refunds go back to the original payment method. Stripe and your bank decide how long they take to show, usually 5 to 10 business days.

## Safety

- If a product is recalled or you think it is unsafe, stop using it and write to us straight away.
`;

const contact = `# Contact

Questions about an order or a product? Write to {{supportEmail}} or use the form below. Please include your order number if you have one.

- We reply within **2 business days**.
- To check where your order is, use the order status page. It is quicker.
`;

export const POLICY_TEMPLATES = { terms, privacy, shipping, returns, contact } as const;

export const POLICY_TITLES = {
  terms: "Terms of sale",
  privacy: "Privacy",
  shipping: "Shipping",
  returns: "Returns",
  contact: "Contact",
} as const;

function windowBullet(profile: ShippingProfile): string {
  const min = profile.handlingDaysMin + profile.transitDaysMin;
  const max = profile.handlingDaysMax + profile.transitDaysMax;
  return `- **${profile.name}:** ${min === max ? `${min}` : `${min} to ${max}`} days`;
}

/** Fills every placeholder. Throws when one is left over, so a typo in a template cannot reach a brand. */
export function renderPolicies(values: PolicyValues): Record<keyof typeof POLICY_TEMPLATES, { title: string; markdown: string }> {
  if (values.shippingProfiles.length === 0) throw new Error("renderPolicies needs at least one shipping profile for the delivery windows");
  const map: Record<string, string> = {
    brandName: values.brandName,
    supportEmail: values.supportEmail,
    deliveryWindows: values.shippingProfiles.map(windowBullet).join("\n"),
    contactDays: String(RETENTION_DAYS.contactMessage),
    issueDays: String(RETENTION_DAYS.issueReport),
    taskDays: String(RETENTION_DAYS.finishedTask),
    orderDays: String(RETENTION_DAYS.orderPersonalData),
  };
  const out = {} as Record<keyof typeof POLICY_TEMPLATES, { title: string; markdown: string }>;
  for (const slug of Object.keys(POLICY_TEMPLATES) as (keyof typeof POLICY_TEMPLATES)[]) {
    const markdown = POLICY_TEMPLATES[slug].replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
      const value = map[key];
      if (value === undefined) throw new Error(`Unknown placeholder {{${key}}} in the ${slug} template`);
      return value;
    });
    out[slug] = { title: POLICY_TITLES[slug], markdown: markdown.trimEnd() + "\n" };
  }
  return out;
}
