// Slice 11: security headers on every response, and a content security policy on every page.

/** Where the contact form's Turnstile widget loads from (Slice 10). */
const TURNSTILE = "https://challenges.cloudflare.com";

/**
 * The page policy. Scripts come only from this site and Turnstile; the brand and structured data are inline
 * JSON, which is data and not script. Styles need 'unsafe-inline' because MUI's Emotion and the brand's
 * first-paint CSS write style elements. Stripe Checkout is a redirect, so it needs only the form target and the
 * API origin; the frame and script entries let Stripe's hosted fields work if a later slice embeds them.
 * `devServer` adds what Vite's hot reload needs and is never used by a build.
 */
export function contentSecurityPolicy(options: { devServer?: boolean } = {}): string {
  const dev = options.devServer === true;
  return [
    "default-src 'self'",
    `script-src 'self' ${TURNSTILE} https://js.stripe.com${dev ? " 'unsafe-inline'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' https://api.stripe.com${dev ? " ws: wss:" : ""}`,
    `frame-src ${TURNSTILE} https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com`,
    "form-action 'self' https://checkout.stripe.com",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

const isDevServer = (): boolean => (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;

/** Returns the response with the security headers set. A response that already carries its own policy keeps it. */
export function withSecurityHeaders(response: Response): Response {
  const secured = new Response(response.body, response);
  const headers = secured.headers;
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(self)");
  headers.set("cross-origin-opener-policy", "same-origin");
  headers.set("strict-transport-security", "max-age=31536000");
  headers.set("x-frame-options", "DENY");
  if ((headers.get("content-type") ?? "").includes("text/html") && !headers.has("content-security-policy")) {
    headers.set("content-security-policy", contentSecurityPolicy({ devServer: isDevServer() }));
  }
  return secured;
}
