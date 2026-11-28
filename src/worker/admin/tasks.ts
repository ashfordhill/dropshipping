import { Hono } from "hono";
import type { AccessIdentity } from "./access";
import { completeTask, type TaskRow } from "./task-actions";
import { likeTerm, listParams, parseJsonObject, sortColumn, str } from "./util";

type App = { Bindings: Env; Variables: { admin: AccessIdentity } };

// AD-02: the operator task inbox. Tasks come from the workflow (timeouts, failed placements) and from the
// assisted adapter (place this order, then enter its tracking).
export const adminTasks = new Hono<App>();

const SORTS = { createdAt: "t.created_at", status: "t.status", kind: "t.kind", title: "t.title" };

type Joined = TaskRow & { number: string; brand_slug: string; order_status: string };

const SELECT = `SELECT t.id, t.order_id, t.kind, t.title, t.detail, t.status, t.created_at, t.resolved_at, t.resolution, t.resolved_by, o.number, o.brand_slug, o.status AS order_status
  FROM operator_tasks t JOIN orders o ON o.id = t.order_id`;

function view(r: Joined, full: boolean) {
  return {
    id: r.id,
    orderId: r.order_id,
    orderNumber: r.number,
    brand: r.brand_slug,
    orderStatus: r.order_status,
    kind: r.kind,
    title: r.title,
    status: r.status,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
    resolvedBy: r.resolved_by,
    ...(full ? { detail: parseJsonObject(r.detail), resolution: parseJsonObject(r.resolution) } : {}),
  };
}

adminTasks.get("/", async (c) => {
  const p = listParams(c);
  const where: string[] = [];
  const binds: unknown[] = [];
  const status = str(p.filter.status);
  if (status === "open" || status === "done") (where.push(`t.status = ?${binds.length + 1}`), binds.push(status));
  const kind = str(p.filter.kind);
  if (kind) (where.push(`t.kind = ?${binds.length + 1}`), binds.push(kind));
  const orderId = str(p.filter.orderId);
  if (orderId) (where.push(`t.order_id = ?${binds.length + 1}`), binds.push(orderId));
  const q = str(p.filter.q);
  if (q) (where.push(`(o.number LIKE ?${binds.length + 1} ESCAPE '\\' OR t.title LIKE ?${binds.length + 1} ESCAPE '\\')`), binds.push(likeTerm(q)));
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM operator_tasks t JOIN orders o ON o.id = t.order_id ${clause}`).bind(...binds).first<{ n: number }>();
  const rows = await c.env.DB
    .prepare(`${SELECT} ${clause} ORDER BY ${sortColumn(p.sort, SORTS, "t.created_at")} ${p.order}, t.id LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`)
    .bind(...binds, p.perPage, (p.page - 1) * p.perPage)
    .all<Joined>();
  return c.json({ total: total?.n ?? 0, data: rows.results.map((r) => view(r, false)) });
});

adminTasks.get("/:id", async (c) => {
  const row = await c.env.DB.prepare(`${SELECT} WHERE t.id = ?1`).bind(c.req.param("id")).first<Joined>();
  if (!row) return c.json({ error: "not_found" }, 404);
  return c.json({ data: view(row, true) });
});

// Completing a task: what the body holds depends on the task's kind (see task-actions.ts).
adminTasks.post("/:id/complete", async (c) => {
  const row = await c.env.DB.prepare(`${SELECT} WHERE t.id = ?1`).bind(c.req.param("id")).first<Joined>();
  if (!row) return c.json({ error: "not_found" }, 404);
  const body: unknown = await c.req.json().catch(() => ({}));
  const outcome = await completeTask(c.env, row, body, c.get("admin").email);
  return c.json(outcome.body, outcome.status);
});
