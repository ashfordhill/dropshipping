import { NonRetryableError } from "cloudflare:workflows";
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import {
  addDays,
  CONSENT_WAIT_DAYS,
  DELIVERY_WAIT_DAYS,
  MAX_DELAY_ROUNDS,
  needsExpressConsent,
  planDeadlines,
  revisedShipBy,
  secondsBetween,
  VENDOR_CONFIRM_DAYS,
} from "../../shared/orders/policy.ts";
import { InvalidTransitionError, SYSTEM, type Actor } from "../../shared/orders/state-machine.ts";
import { defaultRegistry } from "../fulfillment/adapters/registry";
import { routeOrder, WAITING_ON_OPERATOR_SQL } from "../fulfillment/router";
import { recordEvent } from "../orders/events";
import { loadOrder, loadOrderItems, newActionToken, openOperatorTask, orderOrigin, refundOrder, sendOrderEmail, sha256Hex, type RefundReason } from "../orders/lifecycle";

// OF-02: one workflow instance per paid order (started by the webhook, id = order id). It routes the
// order to a vendor, waits for the vendor to confirm and ship, sends the late notice when the ship-by
// date passes, waits for delivery, and completes. Every status change goes through recordEvent and so
// through the shared state machine (OF-01). A timeout becomes an operator task. Customer and operator
// answers arrive as events; vendors' events arrive the same way.
//
// Time. The workflow works on the order's own timeline: `clock` starts at the order date and moves to
// the time of each event (or deadline). In production an event carries no time, so the clock is the real
// one. The simulator gives events a time, which lets a month-long order run in seconds (OF-08).

export type OrderWorkflowParams = { orderId: string; brandSlug: string };

export interface VendorConfirmedPayload {
  at?: string;
}
export interface ShippedPayload {
  at?: string;
  /** Which lines this parcel carries; omitted means every line not yet shipped. */
  skus?: string[];
  carrier: string;
  trackingNumber: string;
  note?: string;
}
export interface DeliveredPayload {
  at?: string;
}
export interface ConsentPayload {
  at?: string;
}
export interface OperatorResolvedPayload {
  at?: string;
  action: "retry" | "refund";
}

const STEP_CONFIG = { retries: { limit: 3, delay: "5 seconds", backoff: "exponential" }, timeout: "2 minutes" } as const;

interface Plan {
  startAt: string;
  number: string;
  promisedShipBy: string;
  shipBy: string;
  token: string;
  origin: string;
}

export class OrderWorkflow extends WorkflowEntrypoint<Env, OrderWorkflowParams> {
  async run(event: WorkflowEvent<OrderWorkflowParams>, step: WorkflowStep): Promise<{ status: string }> {
    const env = this.env;
    const orderId = event.payload.orderId;
    const registry = defaultRegistry();

    const plan: Plan | null = await step.do("plan", STEP_CONFIG, async () => {
      const order = await loadOrder(env.DB, orderId);
      if (!order) return null;
      const row = await env.DB
        .prepare(
          `SELECT MAX(sp.handling_days_max) AS days FROM order_items i
           JOIN variants v ON v.id = i.variant_id JOIN products p ON p.id = v.product_id
           JOIN shipping_profiles sp ON sp.id = p.shipping_profile_id WHERE i.order_id = ?1`,
        )
        .bind(orderId)
        .first<{ days: number | null }>();
      const { promisedShipBy, shipBy } = planDeadlines(order.createdAt, row?.days ?? 4);
      const token = newActionToken();
      await env.DB
        .prepare("UPDATE orders SET promised_ship_by = ?2, ship_by_at = ?3, action_token_hash = ?4 WHERE id = ?1")
        .bind(orderId, promisedShipBy, shipBy, await sha256Hex(token))
        .run();
      await recordEvent(env.DB, { orderId, key: "plan", type: "ship_by_set", at: order.createdAt, detail: { promisedShipBy, shipBy } });
      return { startAt: order.createdAt, number: order.number, promisedShipBy, shipBy, token, origin: await orderOrigin(env.DB, order) };
    });
    if (!plan) return { status: "missing" };

    let clock = plan.startAt;
    // The order's own time after an event or a deadline. Never goes backwards.
    const tick = (name: string, hint?: string): Promise<string> =>
      step.do(name, STEP_CONFIG, async () => {
        const candidate = hint ?? new Date().toISOString();
        return Date.parse(candidate) > Date.parse(clock) ? candidate : clock;
      });

    // Waits for an event until `dueAt`. A timeout is an answer, not an error.
    async function waitFor<T>(name: string, type: string, dueAt: string): Promise<{ payload: T } | null> {
      try {
        const received = await step.waitForEvent(name, { type, timeout: secondsBetween(clock, dueAt) * 1000 });
        return { payload: received.payload as T };
      } catch {
        return null;
      }
    }

    // A timeout happened at its deadline. An event happened when it says it did, or now if it does not say.
    const hintFor = (received: { payload: { at?: string | undefined } } | null, dueAt: string): string | undefined => (received ? received.payload.at : dueAt);

    const refund = async (name: string, reason: RefundReason, actor: Actor = SYSTEM) => {
      try {
        await step.do(name, { ...STEP_CONFIG, retries: { limit: 5, delay: "10 seconds", backoff: "exponential" } }, async () => {
          await refundOrder(env, orderId, actor, reason, clock);
        });
      } catch (error) {
        // The customer is owed the refund. Leave it to an operator rather than lose the order.
        await step.do(`${name}-failed`, STEP_CONFIG, async () => {
          const order = await loadOrder(env.DB, orderId);
          if (order) await openOperatorTask(env, order, name, { kind: "refund_failed", title: `Refund for ${order.number} failed`, detail: { error: String(error).slice(0, 200) } }, clock);
        });
      }
    };

    // ---- Placement and vendor confirmation --------------------------------------------------------
    for (let round = 1; ; round++) {
      const placed = await step.do(`place-${round}`, STEP_CONFIG, async () => {
        const order = await loadOrder(env.DB, orderId);
        if (!order) throw new NonRetryableError("order disappeared");
        await recordEvent(env.DB, { orderId, key: `placing:${round}`, type: "status_changed", at: clock, to: "placing", from: order.status as "paid" | "needsAttention", detail: { note: round === 1 ? "Routing the order to vendors" : "Placing the order again" } });
        const outcome = await routeOrder(env, registry, order, round, clock);
        if (outcome.failed.length === 0) {
          await recordEvent(env.DB, { orderId, key: `awaiting:${round}`, type: "status_changed", at: clock, from: "placing", to: "awaitingVendor", detail: { note: outcome.handedToOperator.length > 0 ? "Handed to the operator to place with the vendor" : "Placed with the vendor" } });
          // A person placing an order by hand (assisted vendor), or approving a payment, has until the ship-by date.
          const pending = await env.DB.prepare(`SELECT 1 AS x FROM fulfillments f WHERE f.order_id = ?1 AND f.status = 'placed' AND ${WAITING_ON_OPERATOR_SQL}`).bind(orderId).first();
          return pending ? ("awaiting-operator" as const) : ("awaiting" as const);
        }
        await recordEvent(env.DB, { orderId, key: `attention:${round}`, type: "status_changed", at: clock, from: "placing", to: "needsAttention", detail: { note: "A line could not be placed" } });
        for (const failure of outcome.failed) {
          await openOperatorTask(env, order, `placement-${round}-${failure.itemId}`, failure.task, clock);
        }
        return "attention" as const;
      });

      if (placed === "awaiting" || placed === "awaiting-operator") {
        const confirmDue = placed === "awaiting-operator" ? plan.shipBy : [addDays(clock, VENDOR_CONFIRM_DAYS), plan.shipBy].sort()[0]!;
        const confirmed = await waitFor<VendorConfirmedPayload>(`wait-confirmed-${round}`, "vendor-confirmed", confirmDue);
        clock = await tick(`clock-confirmed-${round}`, hintFor(confirmed, confirmDue));
        if (confirmed) {
          await step.do(`confirmed-${round}`, STEP_CONFIG, async () => {
            await recordEvent(env.DB, { orderId, key: `confirmed:${round}`, type: "status_changed", actor: { kind: "vendor" }, at: clock, from: "awaitingVendor", to: "vendorConfirmed", detail: { note: "The vendor confirmed the order" } });
            await env.DB.prepare("UPDATE fulfillments SET status = 'confirmed' WHERE order_id = ?1 AND status = 'placed'").bind(orderId).run();
          });
          break;
        }
        await step.do(`silent-${round}`, STEP_CONFIG, async () => {
          const order = (await loadOrder(env.DB, orderId))!;
          await recordEvent(env.DB, { orderId, key: `silent:${round}`, type: "status_changed", at: clock, from: "awaitingVendor", to: "needsAttention", detail: { note: "The vendor has not confirmed in time" } });
          await openOperatorTask(env, order, `silent-${round}`, { kind: "vendor_silent", title: `The vendor has not confirmed ${order.number}`, detail: { waitedDays: VENDOR_CONFIRM_DAYS } }, clock);
        });
      }

      // The order needs attention. The operator has until the ship-by date; after that the customer is
      // refunded, so nobody is left waiting past the promised date without a word.
      const answer = await waitFor<OperatorResolvedPayload>(`wait-operator-${round}`, "operator-resolved", plan.shipBy);
      clock = await tick(`clock-operator-${round}`, hintFor(answer, plan.shipBy));
      if (!answer || answer.payload.action === "refund") {
        await step.do(`operator-closed-${round}`, STEP_CONFIG, async () => {
          await recordEvent(env.DB, { orderId, key: `operator:${round}`, type: answer ? "operator_resolved" : "operator_timeout", actor: answer ? { kind: "operator" } : SYSTEM, at: clock, detail: { action: answer ? "refund" : "none before the ship-by date" } });
        });
        await refund(`refund-attention-${round}`, "could-not-fulfil", answer ? { kind: "operator" } : SYSTEM);
        return { status: "refunded" };
      }
      await step.do(`operator-retry-${round}`, STEP_CONFIG, async () => {
        await recordEvent(env.DB, { orderId, key: `operator:${round}`, type: "operator_resolved", actor: { kind: "operator" }, at: clock, detail: { action: "retry" } });
        // Tasks for placing an order by hand and entering its tracking stay open: they are still to be done.
        await env.DB.prepare("UPDATE operator_tasks SET status = 'done', resolved_at = ?2 WHERE order_id = ?1 AND status = 'open' AND kind NOT IN ('place_vendor_order', 'enter_tracking')").bind(orderId, clock).run();
      });
    }

    // ---- Shipping, with the FTC delay-notice rules (BUSINESS_NOTES 2.6) -------------------------------
    let deadline = plan.shipBy;
    let revised = plan.promisedShipBy;
    let delays = 0;
    for (let k = 1; ; k++) {
      const shipped = await waitFor<ShippedPayload>(`wait-shipped-${k}`, "shipped", deadline);
      if (shipped) {
        clock = await tick(`clock-shipped-${k}`, shipped.payload.at);
        const result = await step.do(`shipment-${k}`, STEP_CONFIG, async () => applyShipment(env, orderId, k, clock, plan.origin, shipped.payload));
        if (result === "closed") return { status: "refunded" };
        if (result === "all-shipped") break;
        continue;
      }

      clock = await tick(`clock-late-${k}`, deadline);
      delays++;
      if (delays > MAX_DELAY_ROUNDS) {
        await refund(`refund-delays-${k}`, "no-consent");
        return { status: "refunded" };
      }
      revised = revisedShipBy(revised);
      const consentNeeded = needsExpressConsent(delays, plan.promisedShipBy, revised);
      const notice = await step.do(`delay-${delays}`, STEP_CONFIG, async () => {
        const order = await loadOrder(env.DB, orderId);
        if (!order || order.status === "refunded") return "closed" as const;
        if (order.status === "vendorConfirmed") {
          await recordEvent(env.DB, { orderId, key: `late:${delays}`, type: "status_changed", at: clock, from: "vendorConfirmed", to: "late", detail: { note: "The ship-by date passed without a shipment" } });
        }
        const lookupUrl = `${plan.origin}/orders/lookup`;
        const link = (path: string) => `${plan.origin}${path}?order=${encodeURIComponent(order.number)}&token=${plan.token}`;
        await recordEvent(env.DB, {
          orderId,
          key: `delay-notice:${delays}`,
          type: "delay_notice_sent",
          at: clock,
          detail: { round: delays, revisedShipBy: revised, promisedShipBy: plan.promisedShipBy, silenceIsConsent: !consentNeeded, cancelLink: true },
        });
        await sendOrderEmail(
          env,
          order,
          `delay-${delays}`,
          consentNeeded
            ? { kind: "wait-confirmation", revisedShipBy: revised, keepUrl: link("/orders/keep"), cancelUrl: link("/orders/cancel"), answerBy: addDays(clock, CONSENT_WAIT_DAYS) }
            : { kind: "delay-notice", revisedShipBy: revised, cancelUrl: link("/orders/cancel"), lookupUrl },
          clock,
        );
        return "sent" as const;
      });
      if (notice === "closed") return { status: "refunded" };

      if (consentNeeded) {
        const answerBy = addDays(clock, CONSENT_WAIT_DAYS);
        const consent = await waitFor<ConsentPayload>(`wait-consent-${delays}`, "customer-consent", answerBy);
        clock = await tick(`clock-consent-${delays}`, hintFor(consent, answerBy));
        if (!consent) {
          await refund(`refund-no-consent-${delays}`, "no-consent");
          return { status: "refunded" };
        }
        await step.do(`consent-${delays}`, STEP_CONFIG, async () => {
          await recordEvent(env.DB, { orderId, key: `consent:${delays}`, type: "customer_consented", actor: { kind: "customer" }, at: clock, detail: { revisedShipBy: revised } });
        });
      }
      deadline = revised;
    }

    // ---- Delivery -------------------------------------------------------------------------------------
    const deliveredDue = addDays(clock, DELIVERY_WAIT_DAYS);
    const delivered = await waitFor<DeliveredPayload>("wait-delivered", "delivered", deliveredDue);
    clock = await tick("clock-delivered", hintFor(delivered, deliveredDue));
    if (!delivered) {
      await step.do("delivery-unconfirmed", STEP_CONFIG, async () => {
        const order = (await loadOrder(env.DB, orderId))!;
        await openOperatorTask(env, order, "delivery-unconfirmed", { kind: "delivery_unconfirmed", title: `No delivery confirmation for ${order.number} after ${DELIVERY_WAIT_DAYS} days`, detail: { waitedDays: DELIVERY_WAIT_DAYS } }, clock);
      });
      return { status: "shipped" };
    }
    await step.do("delivered", STEP_CONFIG, async () => {
      const order = (await loadOrder(env.DB, orderId))!;
      await recordEvent(env.DB, { orderId, key: "delivered", type: "status_changed", actor: { kind: "vendor" }, at: clock, from: "shipped", to: "delivered", detail: { note: "Delivered" } });
      await env.DB.prepare("UPDATE fulfillments SET status = 'delivered', delivered_at = ?2 WHERE order_id = ?1 AND status = 'shipped'").bind(orderId, clock).run();
      await sendOrderEmail(env, order, "delivered", { kind: "delivered", lookupUrl: `${plan.origin}/orders/lookup` }, clock);
    });
    return { status: "delivered" };
  }
}

/** Records one parcel. When every line has shipped the order moves to `shipped` and the customer gets tracking. */
async function applyShipment(env: Env, orderId: string, k: number, at: string, origin: string, parcel: ShippedPayload): Promise<"partial" | "all-shipped" | "closed" | "ignored"> {
  const order = await loadOrder(env.DB, orderId);
  if (!order || order.status === "refunded") return "closed";
  const items = await loadOrderItems(env.DB, orderId);
  const open = (
    await env.DB.prepare("SELECT f.id, f.order_item_id FROM fulfillments f WHERE f.order_id = ?1 AND f.status IN ('placed', 'confirmed') ORDER BY f.id").bind(orderId).all<{ id: string; order_item_id: string }>()
  ).results;
  const carried = open.filter((f) => {
    if (!parcel.skus) return true;
    const item = items.find((i) => i.id === f.order_item_id);
    return item ? parcel.skus.includes(item.sku) : false;
  });
  if (carried.length === 0) return "ignored";
  for (const f of carried) {
    await env.DB
      .prepare("UPDATE fulfillments SET status = 'shipped', tracking_number = ?2, carrier = ?3, note = ?4, shipped_at = ?5 WHERE id = ?1")
      .bind(f.id, parcel.trackingNumber, parcel.carrier, parcel.note ?? null, at)
      .run();
  }
  await recordEvent(env.DB, {
    orderId,
    key: `parcel:${k}`,
    type: "parcel_shipped",
    actor: { kind: "vendor" },
    at,
    detail: { carrier: parcel.carrier, trackingNumber: parcel.trackingNumber, ...(parcel.note ? { note: parcel.note } : {}), items: carried.length },
  });
  const remaining = open.length - carried.length;
  if (remaining === 0) {
    try {
      await recordEvent(env.DB, { orderId, key: "shipped", type: "status_changed", actor: { kind: "vendor" }, at, from: order.status as "vendorConfirmed" | "late", to: "shipped", detail: { note: "Every line has shipped with tracking" } });
    } catch (error) {
      if (error instanceof InvalidTransitionError) return "closed";
      throw error;
    }
  }
  await sendOrderEmail(
    env,
    order,
    `shipped-${k}`,
    {
      kind: "shipped",
      allShipped: remaining === 0,
      lookupUrl: `${origin}/orders/lookup`,
      parcels: [{ carrier: parcel.carrier, trackingNumber: parcel.trackingNumber, ...(parcel.note ? { note: parcel.note } : {}), items: carried.map((f) => items.find((i) => i.id === f.order_item_id)?.title ?? "Item") }],
    },
    at,
  );
  return remaining === 0 ? "all-shipped" : "partial";
}
