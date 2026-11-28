import { z } from "zod";
import { computeMargin, type MarginResult } from "../pricing/margin.ts";

// SR-01: a candidate is a product idea on its way to a listing. It records where it was found, trend notes,
// a samples log, an evaluation rubric, photos and a compliance checklist. Money is integer cents (CT-02).

export const PLATFORMS = ["amazon", "instagram", "tiktok", "taobao", "1688", "aliexpress", "rednote", "alibaba", "other"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABELS: Record<Platform, string> = {
  amazon: "Amazon",
  instagram: "Instagram",
  tiktok: "TikTok",
  taobao: "Taobao",
  "1688": "1688",
  aliexpress: "AliExpress",
  rednote: "RedNote",
  alibaba: "Alibaba",
  other: "Other",
};

// The board's columns, left to right. "converted" is where a candidate lands once its product draft exists.
export const CANDIDATE_STATUSES = ["idea", "researching", "sampling", "evaluating", "approved", "rejected", "converted"] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];
export const STATUS_LABELS: Record<CandidateStatus, string> = {
  idea: "Idea",
  researching: "Researching",
  sampling: "Sampling",
  evaluating: "Evaluating",
  approved: "Approved",
  rejected: "Rejected",
  converted: "Product draft made",
};

export const SAMPLE_STATUSES = ["requested", "ordered", "in_transit", "received", "tested"] as const;
export const SAMPLE_LABELS: Record<(typeof SAMPLE_STATUSES)[number], string> = {
  requested: "Requested",
  ordered: "Ordered",
  in_transit: "On the way",
  received: "Received",
  tested: "Tested",
};

// The evaluation rubric: each criterion is scored 0 (poor) to 5 (excellent), or left unscored.
export const RUBRIC_CRITERIA = [
  { key: "demand", label: "Demand", help: "Is it already selling, and does it show well in a short video?" },
  { key: "uniqueness", label: "Uniqueness", help: "Is it generic enough to be ours, and not already saturated?" },
  { key: "quality", label: "Quality", help: "How good is the sample in the hand?" },
  { key: "shipping", label: "Shipping", help: "Size, weight, fragility and a DDP line that fits." },
  { key: "compliance", label: "Compliance risk", help: "5 means no safety or import worries." },
] as const;
export type RubricKey = (typeof RUBRIC_CRITERIA)[number]["key"];

// The compliance checklist. The first two are never negotiable: approval is refused until they are ticked.
export const CHECKLIST_ITEMS = [
  { key: "noPlantMaterial", label: "No seeds, soil or plant material", required: true },
  { key: "noKnockoff", label: "Not a copy of a designer toy, licensed character or another brand", required: true },
  { key: "ageGradeKnown", label: "Age grade decided", required: false },
  { key: "batteriesChecked", label: "Batteries checked (type, and whether the shipping line takes them)", required: false },
  { key: "magnetsSmallPartsChecked", label: "Magnets and small parts checked", required: false },
  { key: "cpcPlanned", label: "Children's Product Certificate plan, or not a children's product", required: false },
  { key: "hsCodeFound", label: "HS code found", required: false },
  { key: "originalPhotos", label: "We have our own photos, not the vendor's", required: false },
] as const;
export type ChecklistKey = (typeof CHECKLIST_ITEMS)[number]["key"];

const plain = (max: number) => z.string().trim().min(1).max(max);
const cents = z.number().int().min(0).max(100_000_00);

export const sampleInput = z.object({
  id: z.string().max(60).optional(),
  label: plain(80),
  status: z.enum(SAMPLE_STATUSES),
  trackingNumber: z.string().trim().max(60).default(""),
  costCents: cents.default(0),
  date: z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-11-23").nullable()).default(null),
  note: z.string().trim().max(500).default(""),
});
export type Sample = z.infer<typeof sampleInput>;

const rubricScore = z.preprocess((v) => (v === "" ? null : v), z.number().int().min(0).max(5).nullable());
export const rubricInput = z.object({
  demand: rubricScore.default(null),
  uniqueness: rubricScore.default(null),
  quality: rubricScore.default(null),
  shipping: rubricScore.default(null),
  compliance: rubricScore.default(null),
});
export type Rubric = z.infer<typeof rubricInput>;

export const checklistInput = z.object({
  noPlantMaterial: z.boolean().default(false),
  noKnockoff: z.boolean().default(false),
  ageGradeKnown: z.boolean().default(false),
  batteriesChecked: z.boolean().default(false),
  magnetsSmallPartsChecked: z.boolean().default(false),
  cpcPlanned: z.boolean().default(false),
  hsCodeFound: z.boolean().default(false),
  originalPhotos: z.boolean().default(false),
});
export type Checklist = z.infer<typeof checklistInput>;

/** Only http and https links: a source URL is shown as a link in the back office. */
const httpUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https?:\/\/[^\s]+$/i.test(v), "Use a link that starts with http:// or https://");

export const candidateInput = z.object({
  title: plain(120),
  platform: z.enum(PLATFORMS),
  sourceUrl: httpUrl.default(""),
  status: z.enum(CANDIDATE_STATUSES).default("idea"),
  trendNotes: z.string().trim().max(4000).default(""),
  samples: z.array(sampleInput).max(30).default([]),
  rubric: rubricInput.default({ demand: null, uniqueness: null, quality: null, shipping: null, compliance: null }),
  rubricNotes: z.string().trim().max(2000).default(""),
  checklist: checklistInput.default({ noPlantMaterial: false, noKnockoff: false, ageGradeKnown: false, batteriesChecked: false, magnetsSmallPartsChecked: false, cpcPlanned: false, hsCodeFound: false, originalPhotos: false }),
  supplierCostCents: cents.default(0),
  agentFeeCents: cents.default(0),
  shippingCents: cents.default(0),
  dutyCents: cents.default(0),
  packagingCents: cents.default(0),
  targetPriceCents: cents.default(0),
  currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code").default("USD"),
  listingTitle: z.string().trim().max(100).default(""),
  listingDescription: z.string().trim().max(4000).default(""),
});
export type CandidateInput = z.infer<typeof candidateInput>;

/** The first checklist item that blocks approval, or null. */
export function approvalBlockers(checklist: Checklist): string[] {
  return CHECKLIST_ITEMS.filter((item) => item.required && !checklist[item.key]).map((item) => `Tick "${item.label}" before approving.`);
}

/** The average rubric score out of 5, over the scored criteria; null when none is scored. */
export function rubricAverage(rubric: Rubric): number | null {
  const scores = RUBRIC_CRITERIA.map((c) => rubric[c.key]).filter((s): s is number => typeof s === "number");
  if (scores.length === 0) return null;
  return Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
}

export function candidateMargin(c: Pick<CandidateInput, "supplierCostCents" | "agentFeeCents" | "shippingCents" | "dutyCents" | "packagingCents" | "targetPriceCents">, cacCents?: number): MarginResult {
  return computeMargin({
    priceCents: c.targetPriceCents,
    supplierCostCents: c.supplierCostCents,
    agentFeeCents: c.agentFeeCents,
    shippingCents: c.shippingCents,
    dutyCents: c.dutyCents,
    packagingCents: c.packagingCents,
    ...(cacCents === undefined ? {} : { cacCents }),
  });
}

// SR-03: what the operator supplies to turn an approved candidate into a product draft with a vendor offer.
export const convertInput = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, digits and hyphens").max(60),
  sku: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/, "Use letters, digits and . _ - (up to 40)"),
  vendorId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60),
  adapter: z.enum(["mock", "assisted", "cj", "buckydrop"]).default("assisted"),
  adapterConfig: z.string().max(4000).default('{"channel":"wechat"}'),
  vendorSku: z.string().trim().max(80).default(""),
  shippingProfileId: plain(60),
  brands: z.array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)).max(20).default([]),
});
export type ConvertInput = z.infer<typeof convertInput>;

export const listingDraftInput = z.object({ brand: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60).optional() });

export function candidatePhotoKey(candidateId: string, file: string): string {
  return `candidates/${candidateId}/${file}`;
}
