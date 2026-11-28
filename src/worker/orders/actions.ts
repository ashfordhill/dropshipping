import type { OrderRow } from "./lifecycle";
import { refundOrder, RefundNotAllowedError, tokenMatches } from "./lifecycle";
import { listEvents } from "./events";

// What the customer can do from the links in a delay notice (OF-06): cancel for a full refund, or say
// they still want to wait. The token in the link is the proof; only its hash is stored.

export type ActionResult = "done" | "already" | "not_allowed" | "bad_token";

/** The one-click cancel and refund. Allowed while the order is delayed. */
export async function cancelByCustomer(env: Env, order: OrderRow, token: string, at?: string): Promise<ActionResult> {
  if (!(await tokenMatches(order, token))) return "bad_token";
  if (order.status === "refunded") return "already";
  if (order.status !== "late") return "not_allowed";
  try {
    const refunded = await refundOrder(env, order.id, { kind: "customer" }, "customer-cancelled", at);
    if (!refunded) return "already";
  } catch (error) {
    if (error instanceof RefundNotAllowedError) return "not_allowed";
    throw error;
  }
  // The order is closed; the instance has nothing left to do.
  try {
    await (await env.ORDER_WORKFLOW.get(order.id)).terminate();
  } catch {
    // Already finished or never started: nothing to stop.
  }
  return "done";
}

/** "Yes, keep my order" after a second delay. Only counts while the workflow is waiting for that answer. */
export async function keepWaiting(env: Env, order: OrderRow, token: string): Promise<ActionResult> {
  if (!(await tokenMatches(order, token))) return "bad_token";
  if (order.status !== "late") return "not_allowed";
  const events = await listEvents(env.DB, order.id);
  const notices = events.filter((e) => e.type === "delay_notice_sent");
  const latest = notices[notices.length - 1];
  if (!latest || latest.detail.silenceIsConsent !== false) return "not_allowed";
  if (events.some((e) => e.key === `consent:${String(latest.detail.round)}`)) return "already";
  await (await env.ORDER_WORKFLOW.get(order.id)).sendEvent({ type: "customer-consent", payload: {} });
  return "done";
}
