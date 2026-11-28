import { z } from "zod";
import { ASSISTED_CHANNELS } from "../orders/assisted-message.ts";
import { buckyDropConfigSchema, cjConfigSchema } from "./vendor-config.ts";

// Shapes the admin API accepts. Server and admin screens use the same ones. Money is integer cents (CT-02).

export const PAYMENT_METHODS = ["card", "paypal", "alipay", "wechat_pay", "bank_transfer", "account_balance", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  card: "Card",
  paypal: "PayPal",
  alipay: "Alipay",
  wechat_pay: "WeChat Pay",
  bank_transfer: "Bank transfer",
  account_balance: "Vendor account balance",
  other: "Other",
};

const plain = (max: number) => z.string().trim().min(1).max(max);

// OF-05: recording the vendor payment is the operator's approval of it.
export const placeTaskInput = z.object({
  vendorOrderRef: plain(80),
  costCents: z.number().int().min(0).max(100_000_00),
  paymentMethod: z.enum(PAYMENT_METHODS),
  note: z.string().trim().max(300).optional(),
});
export type PlaceTaskInput = z.infer<typeof placeTaskInput>;

export const trackingTaskInput = z.object({
  carrier: plain(60),
  trackingNumber: z.string().trim().min(3).max(60).regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/, "Use letters, digits, spaces and . _ / -"),
  note: z.string().trim().max(200).optional(),
});
export type TrackingTaskInput = z.infer<typeof trackingTaskInput>;

export const answerTaskInput = z.object({
  action: z.enum(["retry", "refund", "dismiss"]),
  note: z.string().trim().max(300).optional(),
});
export type AnswerTaskInput = z.infer<typeof answerTaskInput>;

// OF-05: the operator's answer to "may we pay this vendor?".
export const approvePaymentInput = z.object({
  action: z.enum(["approve", "decline"]),
  note: z.string().trim().max(300).optional(),
});
export type ApprovePaymentInput = z.infer<typeof approvePaymentInput>;

export const refundOrderInput = z.object({ note: z.string().trim().max(300).optional() });

const slugId = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, digits and hyphens").max(60);

// OF-05: auto-pay is opt-in, and its limit caps each payment: a payment at or below it is made by the
// adapter, a payment above it waits for the operator.
export const vendorInput = z
  .object({
    id: slugId,
    name: plain(60),
    notes: z.string().trim().max(500).default(""),
    active: z.boolean().default(true),
    autoPay: z.boolean().default(false),
    autoPayLimitCents: z.number().int().min(0).max(100_000_00).default(0),
    autoPayLimitCurrency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code").default("USD"),
  })
  .superRefine((vendor, ctx) => {
    if (vendor.autoPay && vendor.autoPayLimitCents < 1) ctx.addIssue({ code: "custom", path: ["autoPayLimitCents"], message: "Auto-pay needs a limit of at least 1 cent for each payment" });
  });

// Offer ids are made from a vendor id and a SKU, so capitals are allowed.
const recordId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "Use letters, digits and . _ -").max(100);

export const OFFER_ADAPTERS = ["mock", "assisted", "cj", "buckydrop"] as const;

export const offerInput = z
  .object({
    id: recordId,
    vendorId: slugId,
    variantId: recordId,
    priority: z.number().int().min(0).max(9),
    adapter: z.enum(OFFER_ADAPTERS),
    // JSON text so the screen can show it as typed; parsed and checked below.
    adapterConfig: z.string().max(4000).default("{}"),
    vendorSku: z.string().trim().max(80).default(""),
    costCents: z.number().int().min(0).max(100_000_00),
    currency: z.string().regex(/^[A-Z]{3}$/).default("USD"),
    active: z.boolean().default(true),
  })
  .superRefine((offer, ctx) => {
    let config: unknown;
    try {
      config = JSON.parse(offer.adapterConfig);
    } catch {
      ctx.addIssue({ code: "custom", path: ["adapterConfig"], message: "Adapter settings must be valid JSON" });
      return;
    }
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      ctx.addIssue({ code: "custom", path: ["adapterConfig"], message: "Adapter settings must be a JSON object" });
      return;
    }
    if (offer.adapter === "assisted") {
      const channel = (config as { channel?: unknown }).channel;
      if (!(ASSISTED_CHANNELS as readonly unknown[]).includes(channel)) {
        ctx.addIssue({ code: "custom", path: ["adapterConfig"], message: `An assisted offer needs {"channel": "${ASSISTED_CHANNELS.join('" | "')}"}` });
      }
    }
    if (offer.adapter === "cj") {
      if (!cjConfigSchema.safeParse(config).success) ctx.addIssue({ code: "custom", path: ["adapterConfig"], message: 'A CJ offer needs {"logisticName": "<shipping method>", "fromCountryCode": "CN"}' });
      if (offer.vendorSku.trim() === "") ctx.addIssue({ code: "custom", path: ["vendorSku"], message: "A CJ offer needs the CJ variant id (vid)" });
    }
    if (offer.adapter === "buckydrop") {
      if (!buckyDropConfigSchema.safeParse(config).success) ctx.addIssue({ code: "custom", path: ["adapterConfig"], message: 'A BuckyDrop offer needs {"spuCode": "...", "platform": "TB", "productPriceCny": 12.34}' });
      if (offer.vendorSku.trim() === "") ctx.addIssue({ code: "custom", path: ["vendorSku"], message: "A BuckyDrop offer needs the BuckyDrop skuCode" });
    }
  });
export type OfferInput = z.infer<typeof offerInput>;

// ---- Products (CT-01, CT-03) ---------------------------------------------------------------------------
// A draft may be saved half filled. Whether the product may go live is decided by canPublish() in
// src/shared/compliance, which the product endpoint runs when the status is "live".

const blankToNull = (value: unknown) => (typeof value === "string" && value.trim() === "" ? null : value);
const nullableBool = z.preprocess(blankToNull, z.boolean().nullable());

export const variantInput = z.object({
  id: z.string().max(100).optional(),
  sku: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/, "Use letters, digits and . _ - (up to 40)"),
  title: plain(60),
  priceCents: z.number().int().min(1, "A price is at least 1 cent").max(100_000_00),
  currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code").default("USD"),
});

export const productInput = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, digits and hyphens").max(60),
  title: plain(100),
  description: z.string().trim().min(1).max(4000),
  status: z.enum(["draft", "live", "retired"]),
  shippingProfileId: plain(60),
  variantLabel: plain(30).default("Option"),
  ageGradeMin: z.preprocess(blankToNull, z.number().int().min(0).max(99).nullable()).default(null),
  batteries: z.preprocess(blankToNull, z.enum(["none", "included", "required"]).nullable()).default(null),
  magnets: nullableBool.default(null),
  smallParts: nullableBool.default(null),
  containsPlantMaterial: nullableBool.default(null),
  cpscRegulated: nullableBool.default(null),
  cpcFile: z.preprocess(blankToNull, z.string().trim().max(200).nullable()).default(null),
  hsCode: z.preprocess(blankToNull, z.string().trim().max(20).nullable()).default(null),
  countryOfOrigin: z.preprocess(blankToNull, z.string().trim().max(2).nullable()).default(null),
  variants: z.array(variantInput).min(1, "A product needs at least one variant").max(30),
  brands: z.array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)).max(20).default([]),
  collections: z.array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)).max(20).default([]),
});
export type ProductInput = z.infer<typeof productInput>;

export const imageAltInput = z.string().trim().min(1, "Describe the picture for people who cannot see it").max(160);
