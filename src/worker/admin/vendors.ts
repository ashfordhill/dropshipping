import { Hono } from "hono";
import { offerInput, vendorInput } from "../../shared/admin/schemas.ts";
import { listParams, sortColumn, str, zodIssues } from "./util";
import type { AccessIdentity } from "./access";

type App = { Bindings: Env; Variables: { admin: AccessIdentity } };

// AD-02: vendors and their offers. OF-05: vendor payment needs the operator's approval unless the vendor has
// auto-pay on, and then only a payment at or below its limit is made without it.
export const adminVendors = new Hono<App>();
export const adminOffers = new Hono<App>();

interface VendorRow {
  id: string;
  name: string;
  notes: string;
  active: number;
  created_at: string;
  auto_pay: number;
  auto_pay_limit_cents: number;
  auto_pay_limit_currency: string;
}
const vendorView = (r: VendorRow & { offers?: number }) => ({
  id: r.id,
  name: r.name,
  notes: r.notes,
  active: r.active === 1,
  autoPay: r.auto_pay === 1,
  autoPayLimitCents: r.auto_pay_limit_cents,
  autoPayLimitCurrency: r.auto_pay_limit_currency,
  createdAt: r.created_at,
  ...(r.offers !== undefined ? { offers: r.offers } : {}),
});

adminVendors.get("/", async (c) => {
  const p = listParams(c);
  const sort = sortColumn(p.sort, { name: "v.name", createdAt: "v.created_at", id: "v.id" }, "v.name");
  const total = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM vendors").first<{ n: number }>();
  const rows = await c.env.DB
    .prepare(`SELECT v.*, (SELECT COUNT(*) FROM vendor_offers o WHERE o.vendor_id = v.id) AS offers FROM vendors v ORDER BY ${sort} ${p.order === "DESC" && p.sort ? "DESC" : "ASC"} LIMIT ?1 OFFSET ?2`)
    .bind(p.perPage, (p.page - 1) * p.perPage)
    .all<VendorRow & { offers: number }>();
  return c.json({ total: total?.n ?? 0, data: rows.results.map(vendorView) });
});

adminVendors.get("/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM vendors WHERE id = ?1").bind(c.req.param("id")).first<VendorRow>();
  return row ? c.json({ data: vendorView(row) }) : c.json({ error: "not_found" }, 404);
});

adminVendors.post("/", async (c) => {
  const parsed = vendorInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", issues: zodIssues(parsed.error) }, 400);
  const v = parsed.data;
  const made = await c.env.DB
    .prepare("INSERT OR IGNORE INTO vendors (id, name, notes, active, created_at, auto_pay, auto_pay_limit_cents, auto_pay_limit_currency) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)")
    .bind(v.id, v.name, v.notes, v.active ? 1 : 0, new Date().toISOString(), v.autoPay ? 1 : 0, v.autoPayLimitCents, v.autoPayLimitCurrency)
    .run();
  if ((made.meta.changes ?? 0) === 0) return c.json({ error: "exists", message: "A vendor with this id already exists." }, 409);
  return c.json({ data: v }, 201);
});

adminVendors.put("/:id", async (c) => {
  const parsed = vendorInput.safeParse({ ...(await c.req.json().catch(() => ({}))), id: c.req.param("id") });
  if (!parsed.success) return c.json({ error: "invalid_input", issues: zodIssues(parsed.error) }, 400);
  const v = parsed.data;
  const done = await c.env.DB
    .prepare("UPDATE vendors SET name = ?2, notes = ?3, active = ?4, auto_pay = ?5, auto_pay_limit_cents = ?6, auto_pay_limit_currency = ?7 WHERE id = ?1")
    .bind(v.id, v.name, v.notes, v.active ? 1 : 0, v.autoPay ? 1 : 0, v.autoPayLimitCents, v.autoPayLimitCurrency)
    .run();
  if ((done.meta.changes ?? 0) === 0) return c.json({ error: "not_found" }, 404);
  return c.json({ data: v });
});

// A vendor with offers is switched off, not deleted: past fulfillments still point at it.
adminVendors.delete("/:id", async (c) => {
  const used = await c.env.DB.prepare("SELECT 1 AS x FROM vendor_offers WHERE vendor_id = ?1 LIMIT 1").bind(c.req.param("id")).first();
  if (used) return c.json({ error: "in_use", message: "This vendor has offers. Switch it off instead of deleting it." }, 409);
  await c.env.DB.prepare("DELETE FROM vendors WHERE id = ?1").bind(c.req.param("id")).run();
  return c.json({ data: { id: c.req.param("id") } });
});

interface OfferRow {
  id: string;
  vendor_id: string;
  variant_id: string;
  priority: number;
  adapter: string;
  adapter_config: string;
  vendor_sku: string;
  cost_cents: number;
  currency: string;
  active: number;
}
const offerView = (r: OfferRow) => ({
  id: r.id,
  vendorId: r.vendor_id,
  variantId: r.variant_id,
  priority: r.priority,
  adapter: r.adapter,
  adapterConfig: r.adapter_config,
  vendorSku: r.vendor_sku,
  costCents: r.cost_cents,
  currency: r.currency,
  active: r.active === 1,
});

adminOffers.get("/", async (c) => {
  const p = listParams(c);
  const where: string[] = [];
  const binds: unknown[] = [];
  const vendorId = str(p.filter.vendorId);
  if (vendorId) (where.push(`vendor_id = ?${binds.length + 1}`), binds.push(vendorId));
  const variantId = str(p.filter.variantId);
  if (variantId) (where.push(`variant_id = ?${binds.length + 1}`), binds.push(variantId));
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const sort = sortColumn(p.sort, { id: "id", vendorId: "vendor_id", variantId: "variant_id", priority: "priority", costCents: "cost_cents" }, "variant_id");
  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM vendor_offers ${clause}`).bind(...binds).first<{ n: number }>();
  const rows = await c.env.DB
    .prepare(`SELECT * FROM vendor_offers ${clause} ORDER BY ${sort} ${p.sort && p.order === "DESC" ? "DESC" : "ASC"}, priority, id LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`)
    .bind(...binds, p.perPage, (p.page - 1) * p.perPage)
    .all<OfferRow>();
  return c.json({ total: total?.n ?? 0, data: rows.results.map(offerView) });
});

adminOffers.get("/:id", async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM vendor_offers WHERE id = ?1").bind(c.req.param("id")).first<OfferRow>();
  return row ? c.json({ data: offerView(row) }) : c.json({ error: "not_found" }, 404);
});

async function checkReferences(env: Env, vendorId: string, variantId: string): Promise<string | null> {
  const vendor = await env.DB.prepare("SELECT 1 AS x FROM vendors WHERE id = ?1").bind(vendorId).first();
  if (!vendor) return "That vendor does not exist.";
  const variant = await env.DB.prepare("SELECT 1 AS x FROM variants WHERE id = ?1").bind(variantId).first();
  if (!variant) return "That variant does not exist.";
  return null;
}

adminOffers.post("/", async (c) => {
  const parsed = offerInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", issues: zodIssues(parsed.error) }, 400);
  const o = parsed.data;
  const problem = await checkReferences(c.env, o.vendorId, o.variantId);
  if (problem) return c.json({ error: "invalid_input", issues: [{ path: "vendorId", message: problem }] }, 400);
  const made = await c.env.DB
    .prepare("INSERT OR IGNORE INTO vendor_offers (id, vendor_id, variant_id, priority, adapter, adapter_config, vendor_sku, cost_cents, currency, active) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)")
    .bind(o.id, o.vendorId, o.variantId, o.priority, o.adapter, o.adapterConfig, o.vendorSku, o.costCents, o.currency, o.active ? 1 : 0)
    .run();
  if ((made.meta.changes ?? 0) === 0) return c.json({ error: "exists", message: "An offer with this id already exists." }, 409);
  return c.json({ data: o }, 201);
});

adminOffers.put("/:id", async (c) => {
  const parsed = offerInput.safeParse({ ...(await c.req.json().catch(() => ({}))), id: c.req.param("id") });
  if (!parsed.success) return c.json({ error: "invalid_input", issues: zodIssues(parsed.error) }, 400);
  const o = parsed.data;
  const problem = await checkReferences(c.env, o.vendorId, o.variantId);
  if (problem) return c.json({ error: "invalid_input", issues: [{ path: "vendorId", message: problem }] }, 400);
  const done = await c.env.DB
    .prepare("UPDATE vendor_offers SET vendor_id = ?2, variant_id = ?3, priority = ?4, adapter = ?5, adapter_config = ?6, vendor_sku = ?7, cost_cents = ?8, currency = ?9, active = ?10 WHERE id = ?1")
    .bind(o.id, o.vendorId, o.variantId, o.priority, o.adapter, o.adapterConfig, o.vendorSku, o.costCents, o.currency, o.active ? 1 : 0)
    .run();
  if ((done.meta.changes ?? 0) === 0) return c.json({ error: "not_found" }, 404);
  return c.json({ data: o });
});

// Offers that placed an order are history; switch them off instead.
adminOffers.delete("/:id", async (c) => {
  const used = await c.env.DB.prepare("SELECT 1 AS x FROM fulfillments WHERE vendor_offer_id = ?1 LIMIT 1").bind(c.req.param("id")).first();
  if (used) return c.json({ error: "in_use", message: "This offer placed an order. Switch it off instead of deleting it." }, 409);
  await c.env.DB.prepare("DELETE FROM vendor_offers WHERE id = ?1").bind(c.req.param("id")).run();
  return c.json({ data: { id: c.req.param("id") } });
});
