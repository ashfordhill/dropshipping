import { Hono } from "hono";
import { BuckyDropAdapter } from "./adapters/buckydrop";
import { WebhookSignatureError } from "./adapters/http";
import { VendorNotConfiguredError } from "./adapters/types";
import { applyVendorUpdate, type LineRow } from "./sync";

// Vendor webhooks. They are public routes (the Access bypass is /api/webhooks/*, DEPLOY.md); the signature is
// what protects them. A good signature gets 200 whether or not we know the order, so the vendor does not retry
// what we have no use for. Anything we could not process is picked up by the tracking cron job.
export const vendorWebhooks = new Hono<{ Bindings: Env }>();

vendorWebhooks.post("/buckydrop", async (c) => {
  let adapter: BuckyDropAdapter;
  try {
    adapter = BuckyDropAdapter.fromConfig({}, c.env);
  } catch (error) {
    if (error instanceof VendorNotConfiguredError) return c.json({ error: "not_configured" }, 503);
    throw error;
  }
  let update;
  try {
    update = await adapter.parseWebhook(c.req.raw);
  } catch (error) {
    if (error instanceof WebhookSignatureError) return c.json({ error: "bad_signature" }, 400);
    throw error;
  }
  for (const ref of update?.vendorOrderRefs ?? []) {
    try {
      const line = await c.env.DB
        .prepare(
          `SELECT f.id, f.order_id, f.order_item_id, f.vendor_order_ref, f.status, f.vendor_status FROM fulfillments f JOIN vendor_offers o ON o.id = f.vendor_offer_id
           WHERE f.vendor_order_ref = ?1 AND o.adapter = 'buckydrop'`,
        )
        .bind(ref)
        .first<LineRow>();
      if (!line || !update) continue;
      // The notice says a parcel has left, not its tracking number: ask for it.
      const report = update.status === "cancelled" ? update : await adapter.getStatus(ref);
      await applyVendorUpdate(c.env, line, report);
    } catch (error) {
      console.error("could not apply a BuckyDrop notice", { error: String(error) });
    }
  }
  return c.json({ ok: true });
});
