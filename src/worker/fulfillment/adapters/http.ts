// Shared by the API adapters (CJ, BuckyDrop): hashing, signing, and a few small helpers. No adapter calls
// out except through `fetch` with a base URL taken from configuration (AQ-03).

async function digestHex(algorithm: "SHA-256" | "MD5", text: string): Promise<string> {
  const digest = await crypto.subtle.digest(algorithm, new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** MD5, the signature BuckyDrop's OpenAPI uses. Workers provide it as a non-standard `digest` algorithm. */
export const md5Hex = (text: string): Promise<string> => digestHex("MD5", text);

/**
 * A reference for our order at a vendor that takes one of its own choosing (CJ `orderNumber`, BuckyDrop
 * `partnerOrderNo`). It is the same for every attempt at the same line, so asking twice never orders twice.
 * It is at most `max` characters: the order number, then a short hash of the idempotency key.
 */
export async function vendorOrderKey(orderNumber: string, idempotencyKey: string, max: number): Promise<string> {
  const hash = (await digestHex("SHA-256", idempotencyKey)).slice(0, 10);
  const safe = orderNumber.replace(/[^A-Za-z0-9-]/g, "").slice(0, max - hash.length - 1);
  return `${safe}-${hash}`;
}

export function trimBase(base: string | undefined, fallback: string): string {
  return (base && base.trim() !== "" ? base.trim() : fallback).replace(/\/+$/, "");
}

/** Whole cents from an amount a vendor writes in major units ("12.34", 12.34). Null when it is not a number. */
export function centsFromAmount(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** A vendor call that failed in a way worth retrying (busy, rate limited, network). The workflow step retries. */
export class VendorTransientError extends Error {}

/** A webhook whose signature does not match. The route answers 400 and does nothing. */
export class WebhookSignatureError extends Error {}

export function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

export function addressLine(shipTo: { line1: string; line2?: string }): string {
  return shipTo.line2 ? `${shipTo.line1}, ${shipTo.line2}` : shipTo.line1;
}
