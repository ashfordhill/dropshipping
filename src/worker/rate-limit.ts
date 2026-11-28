// Slice 11: per-client rate limits for the routes anyone can call. The limits are Workers rate limiting
// bindings (wrangler.jsonc `ratelimits`); the lookup, report, cancel and contact routes use LOOKUP_LIMITER (OF-07); creating a checkout session uses
// CHECKOUT_LIMITER, so nobody can run up Stripe sessions or fill the checkout table.

type Limiter = "CHECKOUT_LIMITER";

/** Answers a 429 or 503 when the caller must stop, or null when the request may go on. */
export async function limitBy(
  c: { env: Env; req: { header(name: string): string | undefined }; json(body: unknown, status: 429 | 503, headers?: Record<string, string>): Response },
  binding: Limiter,
): Promise<Response | null> {
  const limiter = c.env[binding];
  if (!limiter) {
    console.error(`${binding} binding is missing; request refused`);
    return c.json({ error: "unavailable" }, 503);
  }
  const { success } = await limiter.limit({ key: c.req.header("cf-connecting-ip") ?? "unknown" });
  return success ? null : c.json({ error: "rate_limited" }, 429, { "retry-after": "60" });
}
