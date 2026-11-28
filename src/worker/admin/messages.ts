import { Hono } from "hono";
import type { AccessIdentity } from "./access";
import { likeTerm, listParams, sortColumn, str } from "./util";

type App = { Bindings: Env; Variables: { admin: AccessIdentity } };

// AD-02, Slice 10: messages from the storefront contact form, read-only. Replying is done by email.
export const adminMessages = new Hono<App>();

interface Row {
  id: string;
  brand_slug: string;
  name: string;
  email: string;
  order_number: string | null;
  message: string;
  created_at: string;
}

const view = (r: Row) => ({ id: r.id, brand: r.brand_slug, name: r.name, email: r.email, orderNumber: r.order_number, message: r.message, createdAt: r.created_at });

adminMessages.get("/", async (c) => {
  const p = listParams(c);
  const q = str(p.filter.q);
  const where = q ? "WHERE name LIKE ?1 ESCAPE '\\' OR email LIKE ?1 ESCAPE '\\' OR order_number LIKE ?1 ESCAPE '\\' OR message LIKE ?1 ESCAPE '\\'" : "";
  const binds: unknown[] = q ? [likeTerm(q)] : [];
  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM contact_messages ${where}`).bind(...binds).first<{ n: number }>();
  const rows = await c.env.DB
    .prepare(`SELECT * FROM contact_messages ${where} ORDER BY ${sortColumn(p.sort, { createdAt: "created_at", name: "name", brand: "brand_slug" }, "created_at")} ${p.order}, id LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`)
    .bind(...binds, p.perPage, (p.page - 1) * p.perPage)
    .all<Row>();
  return c.json({ total: total?.n ?? 0, data: rows.results.map(view) });
});

adminMessages.get("/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM contact_messages WHERE id = ?1").bind(c.req.param("id")).first<Row>();
  return row ? c.json({ data: view(row) }) : c.json({ error: "not_found" }, 404);
});
