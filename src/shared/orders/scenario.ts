import { parse } from "yaml";
import { z } from "zod";

// OF-08. A scenario is a YAML file that scripts one made-up vendor (and, when needed, a fallback vendor,
// the customer and the operator) so the real workflow can be replayed offline. Times are days after the
// order was placed. A missing `confirm`, `ship` or `deliver` means the vendor never does it.

const days = z.number().min(0).max(400);
const cents = z.number().int().min(0).max(10_000_000);

const placeResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("placed"), costCents: cents }),
  z.object({
    status: z.literal("rejected"),
    reason: z.enum(["out_of_stock", "price_changed", "address_invalid", "other"]),
    detail: z.string().max(200).optional(),
  }),
  z.object({ status: z.literal("needs_operator"), title: z.string().max(120), detail: z.string().max(200).optional() }),
]);

export const vendorScriptSchema = z.object({
  /** The result of each placement attempt, in order. The last one repeats. */
  place: z.array(placeResult).min(1).default([{ status: "placed", costCents: 600 }]),
  confirm: z.object({ afterDays: days }).optional(),
  ship: z
    .array(
      z.object({
        afterDays: days,
        /** Which lines this parcel carries. Omitted means every line not yet shipped. */
        skus: z.array(z.string()).min(1).optional(),
        carrier: z.string().max(40),
        tracking: z.string().max(60),
        note: z.string().max(120).optional(),
      }),
    )
    .optional(),
  deliver: z.object({ afterDays: days }).optional(),
});
export type VendorScript = z.infer<typeof vendorScriptSchema>;
export type PlaceResultScript = z.infer<typeof placeResult>;

export const scenarioSchema = z.object({
  name: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string().max(100),
  summary: z.string().max(600),
  /** What the made-up shopper buys. SKUs belong to the simulator's own demo product. */
  lines: z.array(z.object({ sku: z.string(), quantity: z.number().int().min(1).max(5) })).min(1),
  vendors: z.object({ primary: vendorScriptSchema, fallback: vendorScriptSchema.optional() }),
  /** What the customer does when a notice reaches them. */
  customer: z
    .object({
      /** Use the cancel link in the first delay notice. */
      cancelAfterNotice: z.boolean().optional(),
      /** Answer yes to the "still want to wait?" request. */
      confirmWait: z.boolean().optional(),
      afterDays: days.optional(),
    })
    .optional(),
  /** What the operator does about an open task. */
  operator: z.object({ action: z.enum(["retry", "refund"]), afterDays: days }).optional(),
});
export type Scenario = z.infer<typeof scenarioSchema>;

export function parseScenario(yamlText: string): Scenario {
  return scenarioSchema.parse(parse(yamlText));
}
