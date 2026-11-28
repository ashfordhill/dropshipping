import { overrideAllowed } from "../brand/resolve";

// CP-04: PAYMENTS_MODE=fake exists for local and end-to-end runs and cannot run in production.
// Fake mode is honored only when APP_ENV is development or test; with anything else the Worker
// refuses to take payments at all rather than fall back to a fake checkout.

export type PaymentsMode = { mode: "stripe" } | { mode: "fake" } | { mode: "blocked"; reason: string };

export function paymentsMode(env: { APP_ENV?: string; PAYMENTS_MODE?: string }): PaymentsMode {
  const requested = env.PAYMENTS_MODE ?? "stripe";
  if (requested === "stripe") return { mode: "stripe" };
  if (requested === "fake") {
    if (overrideAllowed(env.APP_ENV)) return { mode: "fake" };
    return { mode: "blocked", reason: "PAYMENTS_MODE=fake is not allowed outside development and test" };
  }
  return { mode: "blocked", reason: `unknown PAYMENTS_MODE "${requested}"` };
}
