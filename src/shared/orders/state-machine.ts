// OF-01: one shared order state machine. The Worker (workflow, cancel link, lookup) and the tests all
// use this table; nothing else decides whether an order may move. Every move is appended to
// `order_events` with who acted and when.

export const ORDER_STATUSES = [
  "paid",
  "placing",
  "awaitingVendor",
  "needsAttention",
  "vendorConfirmed",
  "late",
  "shipped",
  "delivered",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

// BUILD_PLAN Section 2, "Order lifecycle". `delivered` and `refunded` are final.
export const TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  paid: ["placing"],
  placing: ["awaitingVendor", "needsAttention"],
  awaitingVendor: ["vendorConfirmed", "needsAttention"],
  needsAttention: ["placing", "refunded"],
  vendorConfirmed: ["shipped", "late"],
  late: ["shipped", "refunded"],
  shipped: ["delivered"],
  delivered: [],
  refunded: [],
};

export function isOrderStatus(value: string): value is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value);
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isFinal(status: OrderStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: string,
    readonly to: string,
  ) {
    super(`An order cannot move from ${from} to ${to}`);
  }
}

export function assertTransition(from: string, to: string): asserts to is OrderStatus {
  if (!isOrderStatus(from) || !isOrderStatus(to) || !canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/** Who acted. Recorded with every event (OF-01). */
export type Actor = { kind: "system" | "customer" | "vendor" | "operator"; id?: string };
export const SYSTEM: Actor = { kind: "system", id: "order-workflow" };

/** Customer-facing words for each status. A late order is "Delayed"; internal states read as "Being prepared". */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  paid: "Order received",
  placing: "Being prepared",
  awaitingVendor: "Being prepared",
  needsAttention: "Being prepared",
  vendorConfirmed: "Being prepared",
  late: "Delayed",
  shipped: "Shipped",
  delivered: "Delivered",
  refunded: "Refunded",
};
