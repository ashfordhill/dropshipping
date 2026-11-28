import { issueResolutionInput } from "../../shared/support/schemas.ts";
import { resolveIssue } from "../support/issues";
import { answerTaskInput, approvePaymentInput, placeTaskInput, trackingTaskInput } from "../../shared/admin/schemas.ts";
import { defaultRegistry } from "../fulfillment/adapters/registry";
import { AWAITING_APPROVAL } from "../fulfillment/adapters/types";
import { placeApprovedLine } from "../fulfillment/router";
import { recordEvent } from "../orders/events";
import { loadOrder, openOperatorTask, type OrderRow } from "../orders/lifecycle";
import { parseJsonObject, zodIssues } from "./util";

// Completing an operator task (AD-02). What the operator records goes on the order's record, and the
// workflow is told through the same events a vendor adapter would send (OF-03), so it cannot tell a person
// from an API. The operator's address is recorded as the actor (OF-01).

export interface TaskRow {
  id: string;
  order_id: string;
  kind: string;
  title: string;
  detail: string;
  status: "open" | "done";
  created_at: string;
  resolved_at: string | null;
  resolution: string;
  resolved_by: string | null;
}

export type TaskOutcome = { status: 200 | 400 | 404 | 409 | 502; body: Record<string, unknown> };

const ok = (body: Record<string, unknown> = {}): TaskOutcome => ({ status: 200, body: { ok: true, ...body } });
const fail = (status: TaskOutcome["status"], error: string, message: string, extra: Record<string, unknown> = {}): TaskOutcome => ({ status, body: { error, message, ...extra } });

async function markDone(db: D1Database, task: TaskRow, order: OrderRow, who: string, resolution: Record<string, unknown>, action?: string): Promise<boolean> {
  const done = await db
    .prepare("UPDATE operator_tasks SET status = 'done', resolved_at = ?2, resolution = ?3, resolved_by = ?4 WHERE id = ?1 AND status = 'open'")
    .bind(task.id, new Date().toISOString(), JSON.stringify(resolution), who)
    .run();
  if ((done.meta.changes ?? 0) === 0) return false;
  await recordEvent(db, { orderId: order.id, key: `task-done:${task.id}`, type: "operator_task_done", actor: { kind: "operator", id: who }, detail: { title: task.title, kind: task.kind, ...(action ? { action } : {}) } });
  return true;
}

async function sendToWorkflow(env: Env, orderId: string, events: { type: string; payload: Record<string, unknown> }[]): Promise<void> {
  const instance = await env.ORDER_WORKFLOW.get(orderId);
  for (const event of events) await instance.sendEvent(event);
}

export async function completeTask(env: Env, task: TaskRow, body: unknown, who: string): Promise<TaskOutcome> {
  if (task.status === "done") return fail(409, "already_done", "This task is already done.");
  const order = await loadOrder(env.DB, task.order_id);
  if (!order) return fail(404, "order_missing", "The order for this task no longer exists.");
  const detail = parseJsonObject(task.detail);
  const db = env.DB;
  const actor = { kind: "operator", id: who } as const;

  if (task.kind === "place_vendor_order") {
    const parsed = placeTaskInput.safeParse(body);
    if (!parsed.success) return fail(400, "invalid_input", "Check the highlighted fields.", { issues: zodIssues(parsed.error) });
    const input = parsed.data;
    const fulfillmentId = typeof detail.fulfillmentId === "string" ? detail.fulfillmentId : "";
    const fulfillment = await db.prepare("SELECT id, currency, status FROM fulfillments WHERE id = ?1 AND order_id = ?2").bind(fulfillmentId, order.id).first<{ id: string; currency: string; status: string }>();
    if (!fulfillment) return fail(409, "no_fulfillment", "This order line has no vendor order to record against (the order may have been refunded).");
    if (fulfillment.status === "cancelled") return fail(409, "cancelled", "The vendor order for this line was cancelled.");

    await db
      .prepare("UPDATE fulfillments SET vendor_order_ref = ?2, cost_cents = ?3, payment_method = ?4 WHERE id = ?1")
      .bind(fulfillment.id, input.vendorOrderRef, input.costCents, input.paymentMethod)
      .run();
    await recordEvent(db, {
      orderId: order.id,
      key: `vendor-recorded:${fulfillment.id}`,
      type: "vendor_order_recorded",
      actor,
      detail: { sku: String(detail.sku ?? ""), vendorOrderRef: input.vendorOrderRef, costCents: input.costCents, currency: fulfillment.currency, paymentMethod: input.paymentMethod, ...(input.note ? { note: input.note } : {}) },
    });
    // The next job: tracking, once the vendor ships. No notice to the operator who is doing this one.
    await openOperatorTask(
      env,
      order,
      `track-${String(detail.itemId ?? fulfillment.id)}`,
      {
        kind: "enter_tracking",
        title: `Enter tracking for ${String(detail.title ?? "the item")} (vendor order ${input.vendorOrderRef})`,
        detail: { itemId: detail.itemId, fulfillmentId: fulfillment.id, sku: detail.sku, title: detail.title, quantity: detail.quantity, vendorName: detail.vendorName, vendorOrderRef: input.vendorOrderRef },
      },
      undefined,
      { notify: false },
    );

    // When every hand-placed line is recorded the vendor has, in effect, confirmed the order.
    const others = await db.prepare("SELECT COUNT(*) AS n FROM operator_tasks WHERE order_id = ?1 AND kind = 'place_vendor_order' AND status = 'open' AND id != ?2").bind(order.id, task.id).first<{ n: number }>();
    if ((others?.n ?? 0) === 0) {
      try {
        if (order.status === "awaitingVendor") await sendToWorkflow(env, order.id, [{ type: "vendor-confirmed", payload: {} }]);
        // The vendor was not confirmed in time and the order is waiting on an operator: retry, then confirm.
        else if (order.status === "needsAttention") await sendToWorkflow(env, order.id, [{ type: "operator-resolved", payload: { action: "retry" } }, { type: "vendor-confirmed", payload: {} }]);
      } catch (error) {
        console.error("could not tell the workflow", { order: order.number, error: String(error) });
        return fail(502, "workflow_unreachable", "The vendor order is recorded, but the order's workflow could not be told. Try again.");
      }
    }
    await markDone(db, task, order, who, input, undefined);
    return ok();
  }

  if (task.kind === "approve_vendor_payment") {
    // OF-05: nothing is paid to the vendor until the operator says so here.
    const parsed = approvePaymentInput.safeParse(body);
    if (!parsed.success) return fail(400, "invalid_input", "Choose approve or decline.", { issues: zodIssues(parsed.error) });
    if (order.status === "refunded" || order.status === "delivered") return fail(409, "order_closed", `The order is ${order.status}; there is nothing to pay for.`);
    const fulfillmentId = typeof detail.fulfillmentId === "string" ? detail.fulfillmentId : "";
    if (parsed.data.action === "decline") {
      // The line goes back to being unplaced, so a retry can send it to another offer. Nothing was paid.
      await db.prepare("DELETE FROM fulfillments WHERE id = ?1 AND order_id = ?2 AND payment_method = ?3").bind(fulfillmentId, order.id, AWAITING_APPROVAL).run();
      await recordEvent(db, { orderId: order.id, key: `payment-declined:${task.id}`, type: "vendor_payment_declined", actor, detail: { title: String(detail.title ?? ""), vendor: String(detail.vendorName ?? ""), ...(parsed.data.note ? { note: parsed.data.note } : {}) } });
      await markDone(db, task, order, who, { action: "decline", ...(parsed.data.note ? { note: parsed.data.note } : {}) }, "decline");
      return ok();
    }
    const placed = await placeApprovedLine(env, defaultRegistry(), order, fulfillmentId, who, new Date().toISOString());
    if (!placed.ok) return fail(409, "payment_not_made", placed.message);
    await markDone(db, task, order, who, { action: "approve", vendorOrderRef: placed.vendorOrderRef, costCents: placed.costCents, ...(parsed.data.note ? { note: parsed.data.note } : {}) }, "approve");
    return ok();
  }

  if (task.kind === "enter_tracking") {
    const parsed = trackingTaskInput.safeParse(body);
    if (!parsed.success) return fail(400, "invalid_input", "Check the highlighted fields.", { issues: zodIssues(parsed.error) });
    if (order.status === "refunded" || order.status === "delivered") return fail(409, "order_closed", `The order is ${order.status}; there is nothing to ship.`);
    const input = parsed.data;
    try {
      await sendToWorkflow(env, order.id, [
        { type: "shipped", payload: { carrier: input.carrier, trackingNumber: input.trackingNumber, ...(typeof detail.sku === "string" ? { skus: [detail.sku] } : {}), ...(input.note ? { note: input.note } : {}) } },
      ]);
    } catch (error) {
      console.error("could not tell the workflow", { order: order.number, error: String(error) });
      return fail(502, "workflow_unreachable", "The order's workflow could not be told. Try again.");
    }
    await markDone(db, task, order, who, input, undefined);
    return ok();
  }

  if (task.kind === "customer_issue") {
    // A customer's problem report ends in a refund, a partial refund or a reshipment, or is declined (Slice 10).
    const parsed = issueResolutionInput.safeParse(body);
    if (!parsed.success) return fail(400, "invalid_input", "Choose what to do about this report.", { issues: zodIssues(parsed.error) });
    const issueId = typeof detail.issueId === "string" ? detail.issueId : "";
    const result = await resolveIssue(env, order, issueId, parsed.data, who);
    if (!result.ok) return fail(result.status, result.error, result.message);
    await markDone(db, task, order, who, { ...result.summary, ...(parsed.data.note ? { note: parsed.data.note } : {}) }, String(result.summary.action));
    return ok();
  }

  if (task.kind === "dispute") {
    // The evidence is gathered when the dispute opens; the operator submits it in Stripe's dashboard and closes the task here.
    const parsed = answerTaskInput.safeParse({ action: "dismiss", note: (body as { note?: unknown } | null)?.note });
    if (!parsed.success) return fail(400, "invalid_input", "The note is too long.", { issues: zodIssues(parsed.error) });
    await markDone(db, task, order, who, { action: "evidence_submitted", ...(parsed.data.note ? { note: parsed.data.note } : {}) }, "evidence submitted");
    return ok();
  }

  // Every other task is an answer to the operator: retry placing the order, refund it, or dismiss the task.
  const parsed = answerTaskInput.safeParse(body);
  if (!parsed.success) return fail(400, "invalid_input", "Choose what to do.", { issues: zodIssues(parsed.error) });
  const { action, note } = parsed.data;
  if (action !== "dismiss") {
    if (order.status !== "needsAttention") return fail(409, "not_waiting", `The order is ${order.status}, so it is not waiting for a retry or a refund. Use Dismiss, or refund from the order page.`);
    try {
      await sendToWorkflow(env, order.id, [{ type: "operator-resolved", payload: { action } }]);
    } catch (error) {
      console.error("could not tell the workflow", { order: order.number, error: String(error) });
      return fail(502, "workflow_unreachable", "The order's workflow could not be told. Try again.");
    }
  }
  await markDone(db, task, order, who, { action, ...(note ? { note } : {}) }, action);
  return ok();
}
