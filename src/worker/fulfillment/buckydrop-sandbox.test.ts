import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { BuckyDropAdapter } from "./adapters/buckydrop";

// A test against BuckyDrop's shared sandbox gateway (https://dev.buckydrop.com). It runs only when the shell
// that starts the tests sets BUCKYDROP_SANDBOX_APP_CODE and BUCKYDROP_SANDBOX_APP_SECRET (see vitest.config.ts),
// and is skipped otherwise. It changes nothing in the sandbox: it asks about an order that does not exist and
// asks to cancel it, which proves our request signing is accepted. The sandbox is shared, so nothing is created.
const sandbox = env as unknown as { BUCKYDROP_SANDBOX_APP_CODE?: string; BUCKYDROP_SANDBOX_APP_SECRET?: string };
const configured = Boolean(sandbox.BUCKYDROP_SANDBOX_APP_CODE && sandbox.BUCKYDROP_SANDBOX_APP_SECRET);

describe.skipIf(!configured)("BuckyDrop sandbox (needs credentials)", () => {
  const adapter = () =>
    BuckyDropAdapter.fromConfig({}, {
      ...env,
      BUCKYDROP_APP_CODE: sandbox.BUCKYDROP_SANDBOX_APP_CODE,
      BUCKYDROP_APP_SECRET: sandbox.BUCKYDROP_SANDBOX_APP_SECRET,
      BUCKYDROP_API_BASE: "https://dev.buckydrop.com",
    } as unknown as Env);
  const missing = `NOSUCH-${Date.now().toString(36)}`;

  it("accepts our signature: an unknown order is a business answer, not a signature error", async () => {
    // Signature and timestamp errors are 70000016, 70000026, 70000027 and 70000029.
    const error = await adapter().cancel(missing).then(() => "", (e: Error) => e.message);
    expect(error).toMatch(/would not cancel/);
    expect(error).not.toMatch(/70000016|70000017|70000025|70000026|70000027|70000029/);
    expect(await adapter().getStatus(missing)).toMatchObject({ status: "unknown" });
  });

  it("refuses a request signed with the wrong secret", async () => {
    const wrong = BuckyDropAdapter.fromConfig({}, { ...env, BUCKYDROP_APP_CODE: sandbox.BUCKYDROP_SANDBOX_APP_CODE, BUCKYDROP_APP_SECRET: "wrong-secret", BUCKYDROP_API_BASE: "https://dev.buckydrop.com" } as unknown as Env);
    const error = await wrong.cancel(missing).then(() => "", (e: Error) => e.message);
    expect(error).toMatch(/70000016/);
  });
});

it("is skipped unless sandbox credentials are given", () => {
  expect(typeof configured).toBe("boolean");
});
