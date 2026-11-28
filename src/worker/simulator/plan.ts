import {
  addDays,
  MAX_DELAY_ROUNDS,
  needsExpressConsent,
  planDeadlines,
  revisedShipBy,
  VENDOR_CONFIRM_DAYS,
  DELIVERY_WAIT_DAYS,
} from "../../shared/orders/policy.ts";
import type { Scenario, VendorScript } from "../../shared/orders/scenario.ts";

// OF-08: turns a scenario into what the test harness feeds the real workflow: for each wait the workflow
// reaches, either an event to deliver or a timeout to force. It follows the workflow's own control flow
// using the same pure date functions, so a scenario is written in days and not in step names.

export interface PlannedEvent {
  step: string;
  type: string;
  payload: Record<string, unknown>;
}
export interface PlannedTimeout {
  step: string;
}

export interface WaitPlan {
  events: PlannedEvent[];
  timeouts: PlannedTimeout[];
  /** The customer follows the cancel link in the first delay notice, at this time. */
  customerCancelAt?: string;
}

/** The handling time of the simulator's demo product (the "tracked" profile in the demo catalog). */
export const SIM_HANDLING_DAYS_MAX = 4;

function placedBy(scenario: Scenario, round: number): VendorScript | null {
  const vendors = [scenario.vendors.primary, scenario.vendors.fallback].filter((v): v is VendorScript => Boolean(v));
  return vendors.find((v) => v.place[Math.min(round, v.place.length) - 1]!.status === "placed") ?? null;
}

export function planWaits(scenario: Scenario, orderedAt: string): WaitPlan {
  const plan: WaitPlan = { events: [], timeouts: [] };
  const { promisedShipBy, shipBy } = planDeadlines(orderedAt, SIM_HANDLING_DAYS_MAX);
  const at = (days: number) => addDays(orderedAt, days);
  const event = (step: string, type: string, payload: Record<string, unknown>) => plan.events.push({ step, type, payload });
  const timeout = (step: string) => plan.timeouts.push({ step });

  // Placement, confirmation, and what the operator does when the order needs attention.
  let round = 1;
  let vendor: VendorScript | null = null;
  for (;;) {
    vendor ??= placedBy(scenario, round);
    if (vendor) {
      const due = [addDays(orderedAt, VENDOR_CONFIRM_DAYS), shipBy].sort()[0]!;
      if (vendor.confirm && at(vendor.confirm.afterDays) <= due) {
        event(`wait-confirmed-${round}`, "vendor-confirmed", { at: at(vendor.confirm.afterDays) });
        break;
      }
      timeout(`wait-confirmed-${round}`);
    }
    const op = scenario.operator;
    if (!op || at(op.afterDays) > shipBy) {
      timeout(`wait-operator-${round}`);
      return plan;
    }
    event(`wait-operator-${round}`, "operator-resolved", { action: op.action, at: at(op.afterDays) });
    if (op.action === "refund") return plan;
    round++;
  }

  // Shipping, with the delay rounds.
  const script = vendor!;
  const parcels = [...(script.ship ?? [])].sort((a, b) => a.afterDays - b.afterDays);
  const lines = scenario.lines.map((l) => l.sku);
  const shippedSkus = new Set<string>();
  let k = 1;
  let deadline = shipBy;
  let revised = promisedShipBy;
  let delays = 0;
  let lastShipAt = orderedAt;

  // Returns false when the order ends before this point (cancelled or refunded).
  const runLateRounds = (until: string | null): boolean => {
    while (until === null || Date.parse(until) > Date.parse(deadline)) {
      timeout(`wait-shipped-${k}`);
      k++;
      delays++;
      if (delays > MAX_DELAY_ROUNDS) return false;
      const noticeAt = deadline;
      revised = revisedShipBy(revised);
      if (needsExpressConsent(delays, promisedShipBy, revised)) {
        if (scenario.customer?.confirmWait) {
          event(`wait-consent-${delays}`, "customer-consent", { at: addDays(noticeAt, 1) });
        } else {
          timeout(`wait-consent-${delays}`);
          return false;
        }
      } else if (scenario.customer?.cancelAfterNotice) {
        plan.customerCancelAt = scenario.customer.afterDays !== undefined ? at(scenario.customer.afterDays) : addDays(noticeAt, 1);
        return false;
      }
      deadline = revised;
    }
    return true;
  };

  for (const parcel of parcels) {
    const when = at(parcel.afterDays);
    if (!runLateRounds(when)) return plan;
    event(`wait-shipped-${k}`, "shipped", {
      at: when,
      carrier: parcel.carrier,
      trackingNumber: parcel.tracking,
      ...(parcel.skus ? { skus: parcel.skus } : {}),
      ...(parcel.note ? { note: parcel.note } : {}),
    });
    k++;
    for (const sku of parcel.skus ?? lines) shippedSkus.add(sku);
    lastShipAt = when;
  }
  if (!lines.every((sku) => shippedSkus.has(sku))) {
    runLateRounds(null);
    return plan;
  }

  // Delivery.
  if (script.deliver && at(script.deliver.afterDays) <= addDays(lastShipAt, DELIVERY_WAIT_DAYS)) {
    event("wait-delivered", "delivered", { at: at(script.deliver.afterDays) });
  } else {
    timeout("wait-delivered");
  }
  return plan;
}
