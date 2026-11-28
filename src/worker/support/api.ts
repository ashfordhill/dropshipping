import { Hono } from "hono";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { contactRequestSchema, issueRequestSchema, MAX_PHOTO_BYTES } from "../../shared/support/schemas.ts";
import { overrideAllowed, resolveBrand } from "../brand/resolve";
import { saveContactMessage } from "./contact";
import { findOrderByNumber, reportIssue } from "./issues";
import { turnstileSiteKey, verifyTurnstile } from "./turnstile";

// Slice 10: the storefront side of after-purchase support. Both forms share the order lookup's rate limit
// (10 a minute per client address). A wrong order number, a wrong email and another brand's order all get the
// same 404, so the issue form cannot be used to find out which orders exist (OF-07).
export const supportApi = new Hono<{ Bindings: Env }>();

supportApi.use("*", async (c, next) => {
  await next();
  c.header("cache-control", "no-store");
  c.header("vary", "host");
});

async function underLimit(c: { env: Env; req: { header(name: string): string | undefined } }): Promise<boolean | null> {
  const limiter = c.env.LOOKUP_LIMITER;
  if (!limiter) return null;
  return (await limiter.limit({ key: c.req.header("cf-connecting-ip") ?? "unknown" })).success;
}

// A customer reports a problem with an order, optionally with a photo (multipart form).
supportApi.post("/issue", async (c) => {
  const allowed = await underLimit(c);
  if (allowed === null) return c.json({ error: "unavailable" }, 503);
  if (!allowed) return c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });
  const declared = Number(c.req.header("content-length") ?? 0);
  if (declared > MAX_PHOTO_BYTES + 256 * 1024) return c.json({ error: "photo_too_big", message: `The photo can be at most ${MAX_PHOTO_BYTES / 1024 / 1024} MB.` }, 413);

  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json({ error: "invalid_request" }, 400);
  }
  const parsed = issueRequestSchema.safeParse({
    orderNumber: form.get("orderNumber"),
    email: form.get("email"),
    category: form.get("category"),
    description: form.get("description"),
  });
  if (!parsed.success) return c.json({ error: "invalid_request", message: parsed.error.issues[0]?.message ?? "Check the form and try again." }, 400);
  const file = form.get("photo");

  const brand = await resolveBrand(c.env.DB, c.req.raw, { allowOverride: overrideAllowed(c.env.APP_ENV) });
  const order = await findOrderByNumber(c.env, brand.slug, parsed.data.orderNumber);
  if (!order || order.email !== parsed.data.email) return c.json({ error: "not_found" }, 404);

  const result = await reportIssue(c.env, order, { category: parsed.data.category, description: parsed.data.description }, file instanceof File ? file : null);
  if (!result.ok) return c.json({ error: result.error, message: result.message }, result.status);
  return c.json({ id: result.issueId, status: "open" }, 201);
});

// What the contact form's widget needs. A null key means there is no challenge (local and test runs only).
supportApi.get("/contact/config", (c) => c.json({ siteKey: turnstileSiteKey(c.env) }));

supportApi.post("/contact", async (c) => {
  const allowed = await underLimit(c);
  if (allowed === null) return c.json({ error: "unavailable" }, 503);
  if (!allowed) return c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });
  const parsed = contactRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_request", message: "Please fill in your name, a valid email and a message of at least 10 characters." }, 400);

  const brand = await resolveBrand(c.env.DB, c.req.raw, { allowOverride: overrideAllowed(c.env.APP_ENV) });
  if (brand.slug === NEUTRAL_BRAND.slug) return c.json({ error: "unknown_brand" }, 404);

  // The challenge is checked before anything is stored.
  const check = await verifyTurnstile(c.env, parsed.data.turnstileToken, c.req.header("cf-connecting-ip"));
  if (check === "failed") return c.json({ error: "challenge_failed", message: "We could not confirm you are not a robot. Please try the check again." }, 400);
  if (check === "unavailable") return c.json({ error: "unavailable", message: "The contact form is not available right now. Please email us instead." }, 503);

  await saveContactMessage(c.env, {
    brandSlug: brand.slug,
    brandName: brand.name,
    name: parsed.data.name,
    email: parsed.data.email,
    orderNumber: parsed.data.orderNumber,
    message: parsed.data.message,
    origin: new URL(c.req.url).origin,
  });
  return c.json({ received: true }, 201);
});
