import { overrideAllowed } from "../brand/resolve";

// The contact form is protected by Cloudflare Turnstile. The browser solves a challenge and sends the token;
// the Worker checks it with Cloudflare before it accepts the message. AQ-03: the verification URL is
// configuration and defaults to the real service, so a test can point it at a stand-in.

export const DEFAULT_TURNSTILE_API_BASE = "https://challenges.cloudflare.com";

export type TurnstileResult = "ok" | "failed" | "unavailable";

/** The public site key the form's widget needs. Null means no widget (development and test only). */
export function turnstileSiteKey(env: { TURNSTILE_SITE_KEY?: string }): string | null {
  return env.TURNSTILE_SITE_KEY?.trim() || null;
}

export async function verifyTurnstile(
  env: { APP_ENV?: string; TURNSTILE_SECRET_KEY?: string; TURNSTILE_API_BASE?: string },
  token: string | undefined,
  ip: string | undefined,
): Promise<TurnstileResult> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    // Without a secret the check cannot run. Only local and test runs may go without it; anywhere else the
    // form refuses messages rather than accept them unchecked.
    return overrideAllowed(env.APP_ENV) ? "ok" : "unavailable";
  }
  if (!token) return "failed";
  const form = new URLSearchParams({ secret, response: token });
  if (ip) form.set("remoteip", ip);
  try {
    const response = await fetch(`${(env.TURNSTILE_API_BASE || DEFAULT_TURNSTILE_API_BASE).replace(/\/+$/, "")}/turnstile/v0/siteverify`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
    });
    if (!response.ok) return "unavailable";
    const body = (await response.json()) as { success?: boolean };
    return body.success === true ? "ok" : "failed";
  } catch (error) {
    console.error("turnstile verification could not be reached", { error: String(error) });
    return "unavailable";
  }
}
