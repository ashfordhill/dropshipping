import { Hono } from "hono";
import { offerInput, imageAltInput } from "../../shared/admin/schemas.ts";
import { productImageKey } from "../../shared/catalog/types.ts";
import {
  approvalBlockers,
  candidateInput,
  candidateMargin,
  candidatePhotoKey,
  checklistInput,
  convertInput,
  listingDraftInput,
  rubricAverage,
  rubricInput,
  type Checklist,
  type Rubric,
  type Sample,
} from "../../shared/sourcing/candidate.ts";
import type { AccessIdentity } from "./access";
import { storeImage } from "./images";
import { brandVoice, draftListing } from "./listing-draft";
import { saveProduct } from "./products";
import { likeTerm, listParams, sortColumn, str, zodIssues } from "./util";

type App = { Bindings: Env; Variables: { admin: AccessIdentity } };

// SR-01, SR-02, SR-03, AD-02: the sourcing pipeline. A candidate moves from idea to approved with notes, a
// samples log, a rubric, photos and a compliance checklist; an approved one becomes a product draft with a
// vendor offer. Nothing here makes a product live: that stays behind canPublish() (CT-03).
export const adminCandidates = new Hono<App>();

interface Row {
  id: string;
  title: string;
  platform: string;
  source_url: string;
  status: string;
  trend_notes: string;
  samples: string;
  rubric: string;
  rubric_notes: string;
  checklist: string;
  photos: string;
  supplier_cost_cents: number;
  agent_fee_cents: number;
  shipping_cents: number;
  duty_cents: number;
  packaging_cents: number;
  target_price_cents: number;
  currency: string;
  listing_title: string;
  listing_description: string;
  product_id: string | null;
  created_at: string;
  updated_at: string;
}

interface Photo {
  file: string;
  alt: string;
}

function readJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const EMPTY_RUBRIC: Rubric = { demand: null, uniqueness: null, quality: null, shipping: null, compliance: null };

function lists(r: Row) {
  const rubric = rubricInput.safeParse(readJson(r.rubric, {}));
  const checklist = checklistInput.safeParse(readJson(r.checklist, {}));
  return {
    samples: readJson<Sample[]>(r.samples, []),
    rubric: rubric.success ? rubric.data : EMPTY_RUBRIC,
    checklist: checklist.success ? checklist.data : checklistInput.parse({}),
    photos: readJson<Photo[]>(r.photos, []),
  };
}

function view(r: Row, full: boolean) {
  const { samples, rubric, checklist, photos } = lists(r);
  const costs = { supplierCostCents: r.supplier_cost_cents, agentFeeCents: r.agent_fee_cents, shippingCents: r.shipping_cents, dutyCents: r.duty_cents, packagingCents: r.packaging_cents, targetPriceCents: r.target_price_cents };
  const margin = candidateMargin(costs);
  const summary = {
    id: r.id,
    title: r.title,
    platform: r.platform,
    sourceUrl: r.source_url,
    status: r.status,
    rubricAverage: rubricAverage(rubric),
    photoCount: photos.length,
    sampleCount: samples.length,
    contributionCents: r.target_price_cents > 0 ? margin.contributionCents : null,
    breakEvenRoas: margin.breakEvenRoas,
    currency: r.currency,
    productId: r.product_id,
    updatedAt: r.updated_at,
  };
  if (!full) return summary;
  return {
    ...summary,
    trendNotes: r.trend_notes,
    samples,
    rubric,
    rubricNotes: r.rubric_notes,
    checklist,
    photos: photos.map((p) => ({ ...p, url: `/api/admin/media/candidates/${r.id}/${p.file}` })),
    ...costs,
    listingTitle: r.listing_title,
    listingDescription: r.listing_description,
    createdAt: r.created_at,
    approvalBlockers: approvalBlockers(checklist),
    margin,
  };
}

const loadRow = (env: Env, id: string) => env.DB.prepare("SELECT * FROM candidates WHERE id = ?1").bind(id).first<Row>();

adminCandidates.get("/", async (c) => {
  const p = listParams(c);
  const where: string[] = [];
  const binds: unknown[] = [];
  const status = str(p.filter.status);
  if (status) (where.push(`status = ?${binds.length + 1}`), binds.push(status));
  const platform = str(p.filter.platform);
  if (platform) (where.push(`platform = ?${binds.length + 1}`), binds.push(platform));
  const q = str(p.filter.q);
  if (q) (where.push(`(title LIKE ?${binds.length + 1} ESCAPE '\\' OR trend_notes LIKE ?${binds.length + 1} ESCAPE '\\')`), binds.push(likeTerm(q)));
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const sort = sortColumn(p.sort, { title: "title", status: "status", platform: "platform", updatedAt: "updated_at" }, "updated_at");
  const direction = p.sort ? (p.order === "ASC" ? "ASC" : "DESC") : "DESC";
  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM candidates ${clause}`).bind(...binds).first<{ n: number }>();
  const rows = await c.env.DB
    .prepare(`SELECT * FROM candidates ${clause} ORDER BY ${sort} ${direction}, id LIMIT ?${binds.length + 1} OFFSET ?${binds.length + 2}`)
    .bind(...binds, p.perPage, (p.page - 1) * p.perPage)
    .all<Row>();
  return c.json({ total: total?.n ?? 0, data: rows.results.map((r) => view(r, false)) });
});

adminCandidates.get("/:id", async (c) => {
  const row = await loadRow(c.env, c.req.param("id"));
  return row ? c.json({ data: view(row, true) }) : c.json({ error: "not_found" }, 404);
});

/** Checks the status rules that the shape alone cannot: approval needs the non-negotiable checklist items. */
function statusProblem(current: string | null, next: string, checklist: Checklist): { path: string; message: string }[] {
  if (next === "converted" && current !== "converted") return [{ path: "status", message: "A candidate becomes a product draft with the Convert button, not by choosing a status." }];
  if (current === "converted" && next !== "converted") return [{ path: "status", message: "This candidate already has a product draft." }];
  if (next === "approved" && current !== "approved") return approvalBlockers(checklist).map((message) => ({ path: "status", message }));
  return [];
}

const samplesJson = (samples: Sample[]) => JSON.stringify(samples.map((s) => ({ ...s, id: s.id || `s-${crypto.randomUUID().slice(0, 8)}` })));

adminCandidates.post("/", async (c) => {
  const parsed = candidateInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", issues: zodIssues(parsed.error) }, 400);
  const d = parsed.data;
  const issues = statusProblem(null, d.status, d.checklist);
  if (issues.length > 0) return c.json({ error: "approval_blocked", message: "This candidate cannot be approved yet.", issues }, 422);
  const id = `cand-${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
  const now = new Date().toISOString();
  await c.env.DB
    .prepare(
      `INSERT INTO candidates (id, title, platform, source_url, status, trend_notes, samples, rubric, rubric_notes, checklist, photos, supplier_cost_cents, agent_fee_cents, shipping_cents, duty_cents, packaging_cents, target_price_cents, currency, listing_title, listing_description, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, '[]', ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?20)`,
    )
    .bind(id, d.title, d.platform, d.sourceUrl, d.status, d.trendNotes, samplesJson(d.samples), JSON.stringify(d.rubric), d.rubricNotes, JSON.stringify(d.checklist), d.supplierCostCents, d.agentFeeCents, d.shippingCents, d.dutyCents, d.packagingCents, d.targetPriceCents, d.currency, d.listingTitle, d.listingDescription, now)
    .run();
  return c.json({ data: view((await loadRow(c.env, id))!, true) }, 201);
});

adminCandidates.put("/:id", async (c) => {
  const id = c.req.param("id");
  const existing = await loadRow(c.env, id);
  if (!existing) return c.json({ error: "not_found" }, 404);
  const parsed = candidateInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", issues: zodIssues(parsed.error) }, 400);
  const d = parsed.data;
  const issues = statusProblem(existing.status, d.status, d.checklist);
  if (issues.length > 0) return c.json({ error: "approval_blocked", message: "This candidate cannot move to that status.", issues }, 422);
  await c.env.DB
    .prepare(
      `UPDATE candidates SET title = ?2, platform = ?3, source_url = ?4, status = ?5, trend_notes = ?6, samples = ?7, rubric = ?8, rubric_notes = ?9, checklist = ?10,
         supplier_cost_cents = ?11, agent_fee_cents = ?12, shipping_cents = ?13, duty_cents = ?14, packaging_cents = ?15, target_price_cents = ?16, currency = ?17,
         listing_title = ?18, listing_description = ?19, updated_at = ?20 WHERE id = ?1`,
    )
    .bind(id, d.title, d.platform, d.sourceUrl, d.status, d.trendNotes, samplesJson(d.samples), JSON.stringify(d.rubric), d.rubricNotes, JSON.stringify(d.checklist), d.supplierCostCents, d.agentFeeCents, d.shippingCents, d.dutyCents, d.packagingCents, d.targetPriceCents, d.currency, d.listingTitle, d.listingDescription, new Date().toISOString())
    .run();
  return c.json({ data: view((await loadRow(c.env, id))!, true) });
});

adminCandidates.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const row = await loadRow(c.env, id);
  if (!row) return c.json({ error: "not_found" }, 404);
  await c.env.DB.prepare("DELETE FROM candidates WHERE id = ?1").bind(id).run();
  for (const photo of lists(row).photos) await c.env.MEDIA.delete(candidatePhotoKey(id, photo.file));
  return c.json({ data: { id } });
});

// Photos: R2 objects under candidates/<id>/. They are served to the back office only; the public media route has no candidates.
adminCandidates.post("/:id/photos", async (c) => {
  const id = c.req.param("id");
  const row = await loadRow(c.env, id);
  if (!row) return c.json({ error: "not_found" }, 404);
  const photos = lists(row).photos;
  if (photos.length >= 12) return c.json({ error: "invalid_input", issues: [{ path: "file", message: "A candidate can have up to 12 photos." }] }, 400);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  const alt = imageAltInput.safeParse(form?.get("alt"));
  if (!form || !(file instanceof File)) return c.json({ error: "invalid_input", issues: [{ path: "file", message: "Choose an image file." }] }, 400);
  if (!alt.success) return c.json({ error: "invalid_input", issues: [{ path: "alt", message: alt.error.issues[0]?.message ?? "Describe the picture." }] }, 400);
  const stored = await storeImage(file, new Set(photos.map((p) => p.file)), (name) => candidatePhotoKey(id, name), c.env.MEDIA);
  if (!stored.ok) return c.json({ error: "invalid_input", issues: [{ path: "file", message: stored.message }] }, 400);
  photos.push({ file: stored.file, alt: alt.data });
  await c.env.DB.prepare("UPDATE candidates SET photos = ?2, updated_at = ?3 WHERE id = ?1").bind(id, JSON.stringify(photos), new Date().toISOString()).run();
  return c.json({ data: view((await loadRow(c.env, id))!, true) }, 201);
});

adminCandidates.delete("/:id/photos/:file", async (c) => {
  const id = c.req.param("id");
  const row = await loadRow(c.env, id);
  if (!row) return c.json({ error: "not_found" }, 404);
  const photos = lists(row).photos;
  const file = c.req.param("file");
  if (!photos.some((p) => p.file === file)) return c.json({ error: "not_found" }, 404);
  await c.env.DB.prepare("UPDATE candidates SET photos = ?2, updated_at = ?3 WHERE id = ?1").bind(id, JSON.stringify(photos.filter((p) => p.file !== file)), new Date().toISOString()).run();
  await c.env.MEDIA.delete(candidatePhotoKey(id, file));
  return c.json({ data: view((await loadRow(c.env, id))!, true) });
});

// SR-03: an approved candidate becomes a product DRAFT with one variant and one vendor offer. Compliance data is
// left for the product editor, so the publish gate decides later whether it can go live (CT-03).
adminCandidates.post("/:id/convert", async (c) => {
  const id = c.req.param("id");
  const row = await loadRow(c.env, id);
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.status === "converted" || row.product_id) return c.json({ error: "already_converted", message: "This candidate already has a product draft.", productId: row.product_id }, 409);
  if (row.status !== "approved") return c.json({ error: "not_approved", message: "Only an approved candidate can become a product draft." }, 409);
  const parsed = convertInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", issues: zodIssues(parsed.error) }, 400);
  const v = parsed.data;
  const { photos, checklist } = lists(row);
  // Approval was checked when the status changed; the checklist could have been edited since.
  const blockers = approvalBlockers(checklist);
  if (blockers.length > 0) return c.json({ error: "approval_blocked", message: "The compliance checklist no longer allows this.", issues: blockers.map((message) => ({ path: "status", message })) }, 422);
  if (row.target_price_cents < 1) return c.json({ error: "invalid_input", issues: [{ path: "targetPriceCents", message: "Set a selling price on the candidate first." }] }, 400);

  const vendor = await c.env.DB.prepare("SELECT 1 AS x FROM vendors WHERE id = ?1").bind(v.vendorId).first();
  if (!vendor) return c.json({ error: "invalid_input", issues: [{ path: "vendorId", message: "That vendor does not exist." }] }, 400);
  const offer = offerInput.safeParse({ id: `${v.vendorId}-${v.sku}`, vendorId: v.vendorId, variantId: v.sku, priority: 0, adapter: v.adapter, adapterConfig: v.adapterConfig, vendorSku: v.vendorSku, costCents: row.supplier_cost_cents, currency: row.currency });
  if (!offer.success) return c.json({ error: "invalid_input", issues: zodIssues(offer.error) }, 400);
  if (await c.env.DB.prepare("SELECT 1 AS x FROM vendor_offers WHERE id = ?1").bind(offer.data.id).first()) {
    return c.json({ error: "invalid_input", issues: [{ path: "sku", message: "A vendor offer with this vendor and SKU already exists." }] }, 400);
  }

  const description = row.listing_description || `Draft listing for ${row.title}. Write the description before this goes live.`;
  const made = await saveProduct(c.env, null, {
    slug: v.slug,
    title: row.listing_title || row.title,
    description,
    status: "draft",
    shippingProfileId: v.shippingProfileId,
    variantLabel: "Option",
    variants: [{ sku: v.sku, title: "Standard", priceCents: row.target_price_cents, currency: row.currency }],
    brands: v.brands,
    collections: [],
  });
  if (made.status !== 201) return c.json(made.body, made.status === 409 ? 409 : 400);

  const o = offer.data;
  const statements = [
    c.env.DB
      .prepare("INSERT INTO vendor_offers (id, vendor_id, variant_id, priority, adapter, adapter_config, vendor_sku, cost_cents, currency, active) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1)")
      .bind(o.id, o.vendorId, o.variantId, o.priority, o.adapter, o.adapterConfig, o.vendorSku, o.costCents, o.currency),
  ];
  // The photos are copied, so the product keeps its own even if the candidate is deleted.
  for (const [position, photo] of photos.entries()) {
    const object = await c.env.MEDIA.get(candidatePhotoKey(id, photo.file));
    if (!object) continue;
    await c.env.MEDIA.put(productImageKey(v.slug, photo.file), await object.arrayBuffer(), { httpMetadata: object.httpMetadata ?? {} });
    statements.push(c.env.DB.prepare("INSERT INTO product_images (id, product_id, file, alt, position) VALUES (?1, ?2, ?3, ?4, ?5)").bind(`${v.slug}/${photo.file}`, v.slug, photo.file, photo.alt, position));
  }
  statements.push(c.env.DB.prepare("UPDATE candidates SET status = 'converted', product_id = ?2, updated_at = ?3 WHERE id = ?1").bind(id, v.slug, new Date().toISOString()));
  await c.env.DB.batch(statements);
  return c.json({ data: { candidate: view((await loadRow(c.env, id))!, true), productId: v.slug, offerId: o.id } }, 201);
});

// Optional: a Workers AI draft of the listing text in a brand's voice. Returned for the operator to edit and save;
// nothing is stored or published here.
adminCandidates.post("/:id/listing-draft", async (c) => {
  const row = await loadRow(c.env, c.req.param("id"));
  if (!row) return c.json({ error: "not_found" }, 404);
  if (!c.env.AI) return c.json({ error: "ai_unavailable", message: "Workers AI is not set up for this deployment. Write the listing text by hand." }, 503);
  const body = listingDraftInput.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: "invalid_input", issues: zodIssues(body.error) }, 400);
  const brandRow = body.data.brand ? await c.env.DB.prepare("SELECT config FROM brands WHERE slug = ?1").bind(body.data.brand).first<{ config: string }>() : null;
  try {
    const draft = await draftListing(c.env.AI, { title: row.title, trendNotes: row.trend_notes, rubricNotes: row.rubric_notes, platform: row.platform, brand: brandVoice(brandRow?.config ?? null) });
    if (!draft) return c.json({ error: "ai_failed", message: "The model gave no usable text. Try again, or write it by hand." }, 502);
    return c.json({ data: { ...draft, draft: true } });
  } catch (error) {
    console.error("listing draft failed", error instanceof Error ? error.message : "unknown");
    return c.json({ error: "ai_failed", message: "The model could not be reached. Try again, or write it by hand." }, 502);
  }
});
