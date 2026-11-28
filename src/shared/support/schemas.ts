import { z } from "zod";

// Slice 10: after-purchase support. Shapes shared by the Worker and the screens.

export const ISSUE_CATEGORIES = ["damaged", "wrong_item", "not_as_described", "missing_item", "not_arrived", "other"] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];
export const ISSUE_CATEGORY_LABELS: Record<IssueCategory, string> = {
  damaged: "It arrived damaged or broken",
  wrong_item: "I received the wrong item",
  not_as_described: "It is not as described",
  missing_item: "Something is missing from my order",
  not_arrived: "It has not arrived",
  other: "Something else",
};

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_OPEN_ISSUES_PER_ORDER = 1;
export const MAX_ISSUES_PER_ORDER = 3;

export const issueRequestSchema = z.object({
  orderNumber: z.string().trim().min(3).max(30),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  category: z.enum(ISSUE_CATEGORIES),
  description: z.string().trim().min(10, "Tell us a little more (at least 10 characters).").max(2000),
});
export type IssueRequest = z.infer<typeof issueRequestSchema>;

export const contactRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  orderNumber: z.string().trim().max(30).optional(),
  message: z.string().trim().min(10).max(3000),
  turnstileToken: z.string().max(4096).optional(),
});
export type ContactRequest = z.infer<typeof contactRequestSchema>;

// What the operator can do with a customer's report (AD-02). A full refund returns what has not yet been
// refunded; a partial refund names an amount in integer cents (CT-02).
export const issueResolutionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("refund"), note: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("partial_refund"), amountCents: z.number().int().positive().max(10_000_000), note: z.string().trim().max(300).optional() }),
  z.object({
    action: z.literal("reship"),
    carrier: z.string().trim().max(60).optional(),
    trackingNumber: z.string().trim().max(80).optional(),
    note: z.string().trim().max(300).optional(),
  }),
  z.object({ action: z.literal("decline"), note: z.string().trim().max(300).optional() }),
]);
export type IssueResolutionInput = z.infer<typeof issueResolutionInput>;

export const turnstileConfigSchema = z.object({ siteKey: z.string().nullable() });

/** A customer's photo for a report. Private: only the back office reads it. */
export const issuePhotoKey = (issueId: string, file: string) => `issues/${issueId}/${file}`;
