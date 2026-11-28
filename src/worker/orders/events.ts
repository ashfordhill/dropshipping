import { InvalidTransitionError, assertTransition, SYSTEM, type Actor, type OrderStatus } from "../../shared/orders/state-machine.ts";

// OF-01: the only place an order's status changes. Each change is one append-only `order_events` row
// (who acted, when, from and to), written in the same batch as the status update, and only if the order
// is still in the state the caller expected. A step the workflow retries records its event once: `key`
// is unique per order.

export interface EventInput {
  orderId: string;
  /** Unique per order. A second call with the same key records nothing. */
  key: string;
  type: string;
  actor?: Actor;
  detail?: Record<string, unknown>;
  /** When it happened on the order's own timeline. Defaults to now. */
  at?: string | undefined;
  /** Move the order to this status as part of the event. */
  to?: OrderStatus;
  /** The status the caller expects the order to be in. Needed with `to`. */
  from?: OrderStatus;
}

export interface RecordedEvent {
  recorded: boolean;
}

async function hasKey(db: D1Database, orderId: string, key: string): Promise<boolean> {
  return Boolean(await db.prepare("SELECT 1 AS x FROM order_events WHERE order_id = ?1 AND key = ?2").bind(orderId, key).first());
}

export async function currentStatus(db: D1Database, orderId: string): Promise<string | null> {
  const row = await db.prepare("SELECT status FROM orders WHERE id = ?1").bind(orderId).first<{ status: string }>();
  return row?.status ?? null;
}

export async function recordEvent(db: D1Database, input: EventInput): Promise<RecordedEvent> {
  const actor = input.actor ?? SYSTEM;
  const now = new Date().toISOString();
  const occurredAt = input.at ?? now;
  const detail = JSON.stringify(input.detail ?? {});
  if (await hasKey(db, input.orderId, input.key)) return { recorded: false };

  if (!input.to) {
    await db
      .prepare(
        `INSERT INTO order_events (order_id, key, type, from_status, to_status, actor_kind, actor_id, detail, occurred_at, recorded_at)
         VALUES (?1, ?2, ?3, NULL, NULL, ?4, ?5, ?6, ?7, ?8) ON CONFLICT (order_id, key) DO NOTHING`,
      )
      .bind(input.orderId, input.key, input.type, actor.kind, actor.id ?? null, detail, occurredAt, now)
      .run();
    return { recorded: true };
  }

  const from = input.from ?? (await currentStatus(db, input.orderId));
  assertTransition(from ?? "", input.to);
  const results = await db.batch([
    db
      .prepare(
        `INSERT INTO order_events (order_id, key, type, from_status, to_status, actor_kind, actor_id, detail, occurred_at, recorded_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 WHERE EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = ?4)`,
      )
      .bind(input.orderId, input.key, input.type, from, input.to, actor.kind, actor.id ?? null, detail, occurredAt, now),
    db.prepare("UPDATE orders SET status = ?2 WHERE id = ?1 AND status = ?3").bind(input.orderId, input.to, from),
  ]);
  // Nothing inserted: another writer moved the order first. The caller decides what that means.
  if ((results[0]?.meta.changes ?? 0) === 0) throw new InvalidTransitionError((await currentStatus(db, input.orderId)) ?? "unknown", input.to);
  return { recorded: true };
}

export interface StoredEvent {
  id: number;
  key: string;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  actorKind: Actor["kind"];
  actorId: string | null;
  detail: Record<string, unknown>;
  occurredAt: string;
}

export async function listEvents(db: D1Database, orderId: string): Promise<StoredEvent[]> {
  const rows = await db
    .prepare(
      "SELECT id, key, type, from_status, to_status, actor_kind, actor_id, detail, occurred_at FROM order_events WHERE order_id = ?1 ORDER BY id",
    )
    .bind(orderId)
    .all<{ id: number; key: string; type: string; from_status: string | null; to_status: string | null; actor_kind: Actor["kind"]; actor_id: string | null; detail: string; occurred_at: string }>();
  return rows.results.map((r) => ({
    id: r.id,
    key: r.key,
    type: r.type,
    fromStatus: r.from_status,
    toStatus: r.to_status,
    actorKind: r.actor_kind,
    actorId: r.actor_id,
    detail: JSON.parse(r.detail) as Record<string, unknown>,
    occurredAt: r.occurred_at,
  }));
}
