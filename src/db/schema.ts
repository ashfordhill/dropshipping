import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { BATTERY_VALUES } from "../shared/compliance/index.ts";
import { PRODUCT_STATUSES } from "../shared/catalog/types.ts";
import { CANDIDATE_STATUSES, PLATFORMS } from "../shared/sourcing/candidate.ts";

// A brand is data (P-01). `config` holds the BrandConfig JSON; it is validated with
// Zod whenever it is read (BT-01, BT-05). `hostnames` is a JSON array copied out of
// the config so the Worker can look a brand up by hostname (BT-02).
export const brands = sqliteTable("brands", {
  slug: text("slug").primaryKey(),
  hostnames: text("hostnames").notNull(),
  config: text("config").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// CT-04: a product's delivery window comes from its shipping profile.
export const shippingProfiles = sqliteTable("shipping_profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  handlingDaysMin: integer("handling_days_min").notNull(),
  handlingDaysMax: integer("handling_days_max").notNull(),
  transitDaysMin: integer("transit_days_min").notNull(),
  transitDaysMax: integer("transit_days_max").notNull(),
});

// CT-01 and CT-03. The compliance columns are nullable so a draft can be saved half
// filled; `canPublish()` in src/shared/compliance decides whether a product may go live.
export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    status: text("status", { enum: PRODUCT_STATUSES }).notNull().default("draft"),
    shippingProfileId: text("shipping_profile_id").notNull(),
    variantLabel: text("variant_label").notNull().default("Option"),
    ageGradeMin: integer("age_grade_min"),
    batteries: text("batteries", { enum: BATTERY_VALUES }),
    magnets: integer("magnets", { mode: "boolean" }),
    smallParts: integer("small_parts", { mode: "boolean" }),
    containsPlantMaterial: integer("contains_plant_material", { mode: "boolean" }),
    cpscRegulated: integer("cpsc_regulated", { mode: "boolean" }),
    cpcFile: text("cpc_file"),
    hsCode: text("hs_code"),
    countryOfOrigin: text("country_of_origin"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("products_status_idx").on(table.status)],
);

// CT-02: integer cents plus a currency code.
export const variants = sqliteTable(
  "variants",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull(),
    sku: text("sku").notNull().unique(),
    title: text("title").notNull(),
    priceCents: integer("price_cents").notNull(),
    currency: text("currency").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [index("variants_product_idx").on(table.productId)],
);

// CT-01: images live in R2 under products/<product slug>/<file>.
export const productImages = sqliteTable(
  "product_images",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull(),
    file: text("file").notNull(),
    alt: text("alt").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [index("product_images_product_idx").on(table.productId)],
);

export const collections = sqliteTable("collections", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  position: integer("position").notNull().default(0),
});

export const productCollections = sqliteTable(
  "product_collections",
  {
    productId: text("product_id").notNull(),
    collectionId: text("collection_id").notNull(),
    position: integer("position").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.productId, table.collectionId] }), index("product_collections_collection_idx").on(table.collectionId)],
);

// CT-01: per-brand visibility. A product shows on a brand's storefront only when it is
// live and has a row here, so sub-brands share one catalog.
export const brandProducts = sqliteTable(
  "brand_products",
  {
    brandSlug: text("brand_slug").notNull(),
    productId: text("product_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.brandSlug, table.productId] })],
);

// CP-03, Slice 4. A checkout record is written by the server before a Stripe session exists. It holds
// the prices the server computed, so the webhook can check what was paid against them and never trusts
// the client or the event for what was bought.
export const checkoutSessions = sqliteTable(
  "checkout_sessions",
  {
    id: text("id").primaryKey(),
    stripeSessionId: text("stripe_session_id").unique(),
    brandSlug: text("brand_slug").notNull(),
    // Site origin the shopper started from; used for return links in emails.
    origin: text("origin").notNull(),
    status: text("status", { enum: ["open", "complete", "expired"] }).notNull().default("open"),
    currency: text("currency").notNull(),
    subtotalCents: integer("subtotal_cents").notNull(),
    shippingCents: integer("shipping_cents").notNull(),
    // JSON array of { variantId, sku, productSlug, title, variantTitle, quantity, unitPriceCents }.
    items: text("items").notNull(),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
  },
  (table) => [index("checkout_sessions_brand_idx").on(table.brandSlug)],
);

// CP-03: events already handled, so a repeated delivery is skipped.
export const webhookEvents = sqliteTable("webhook_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  processedAt: text("processed_at").notNull(),
});

// One counter per brand gives order numbers like DEMO-1001. `last_number` is the last number issued.
export const orderCounters = sqliteTable("order_counters", {
  brandSlug: text("brand_slug").primaryKey(),
  lastNumber: integer("last_number").notNull(),
});

// CP-03: `stripe_session_id` is unique, so one paid session creates exactly one order. Slice 5 adds the
// order state machine and its append-only events; until then `status` stays "paid".
export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    number: text("number").notNull().unique(),
    brandSlug: text("brand_slug").notNull(),
    stripeSessionId: text("stripe_session_id").notNull().unique(),
    checkoutId: text("checkout_id").notNull(),
    status: text("status").notNull().default("paid"),
    email: text("email").notNull(),
    customerName: text("customer_name").notNull(),
    // JSON: { name, line1, line2, city, state, postalCode, country }.
    shippingAddress: text("shipping_address").notNull(),
    currency: text("currency").notNull(),
    subtotalCents: integer("subtotal_cents").notNull(),
    shippingCents: integer("shipping_cents").notNull(),
    discountCents: integer("discount_cents").notNull().default(0),
    totalCents: integer("total_cents").notNull(),
    workflowStartedAt: text("workflow_started_at"),
    confirmationSentAt: text("confirmation_sent_at"),
    // Slice 5. The Stripe payment, kept so a refund can name it.
    paymentIntentId: text("payment_intent_id"),
    // The date the product page promised, and the workflow's own earlier deadline (FTC notes, BUSINESS_NOTES 2.6).
    promisedShipBy: text("promised_ship_by"),
    shipByAt: text("ship_by_at"),
    // SHA-256 of the secret in the cancel and keep-waiting links sent to the customer.
    actionTokenHash: text("action_token_hash"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("orders_email_idx").on(table.email)],
);

export const orderItems = sqliteTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id").notNull(),
    variantId: text("variant_id").notNull(),
    sku: text("sku").notNull(),
    productSlug: text("product_slug").notNull(),
    title: text("title").notNull(),
    variantTitle: text("variant_title").notNull(),
    quantity: integer("quantity").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    currency: text("currency").notNull(),
  },
  (table) => [index("order_items_order_idx").on(table.orderId)],
);

// Development and test only: emails the EmailSender "sends" land here and show at /dev/outbox.
export const emailOutbox = sqliteTable("email_outbox", {
  id: text("id").primaryKey(),
  brandSlug: text("brand_slug").notNull(),
  toAddress: text("to_address").notNull(),
  fromName: text("from_name").notNull(),
  subject: text("subject").notNull(),
  bodyText: text("body_text").notNull(),
  bodyHtml: text("body_html").notNull(),
  createdAt: text("created_at").notNull(),
});

// OF-01, Slice 5. Append-only: triggers in migration 0004 refuse any update or delete. Each row records who
// acted and when. `key` makes a retried workflow step record its event once. `occurred_at` is when it
// happened in the order's own timeline (the simulator runs weeks in seconds); `recorded_at` is the clock.
export const orderEvents = sqliteTable(
  "order_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    orderId: text("order_id").notNull(),
    key: text("key").notNull(),
    type: text("type").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    actorKind: text("actor_kind", { enum: ["system", "customer", "vendor", "operator"] }).notNull(),
    actorId: text("actor_id"),
    // JSON. Never holds card data or secrets.
    detail: text("detail").notNull().default("{}"),
    occurredAt: text("occurred_at").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [uniqueIndex("order_events_order_key_idx").on(table.orderId, table.key), index("order_events_order_idx").on(table.orderId)],
);

// OF-03, Slice 5. Vendors are reached only through a VendorAdapter, chosen per offer.
export const vendors = sqliteTable("vendors", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  notes: text("notes").notNull().default(""),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  // OF-05, Slice 9. Auto-pay is opt-in per vendor. With it on, a payment at or below `autoPayLimitCents`
  // (in `autoPayLimitCurrency`) is made by the adapter; a payment above it always waits for the operator.
  autoPay: integer("auto_pay", { mode: "boolean" }).notNull().default(false),
  autoPayLimitCents: integer("auto_pay_limit_cents").notNull().default(0),
  autoPayLimitCurrency: text("auto_pay_limit_currency").notNull().default("USD"),
});

export const vendorOffers = sqliteTable(
  "vendor_offers",
  {
    id: text("id").primaryKey(),
    vendorId: text("vendor_id").notNull(),
    variantId: text("variant_id").notNull(),
    // 0 is the primary offer; higher numbers are fallbacks, tried in order.
    priority: integer("priority").notNull().default(0),
    adapter: text("adapter", { enum: ["mock", "assisted", "cj", "buckydrop"] }).notNull(),
    // JSON for the adapter, e.g. {"scenario":"happy-path"} for the mock adapter.
    adapterConfig: text("adapter_config").notNull().default("{}"),
    vendorSku: text("vendor_sku").notNull().default(""),
    costCents: integer("cost_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [index("vendor_offers_variant_idx").on(table.variantId), index("vendor_offers_vendor_idx").on(table.vendorId)],
);

// One per order line: what was placed with which vendor, and where it is now.
export const fulfillments = sqliteTable(
  "fulfillments",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id").notNull(),
    orderItemId: text("order_item_id").notNull(),
    vendorOfferId: text("vendor_offer_id").notNull(),
    status: text("status", { enum: ["placed", "confirmed", "shipped", "delivered", "cancelled"] }).notNull().default("placed"),
    vendorOrderRef: text("vendor_order_ref").notNull(),
    costCents: integer("cost_cents").notNull(),
    currency: text("currency").notNull(),
    trackingNumber: text("tracking_number"),
    carrier: text("carrier"),
    // Slice 6. How the operator paid the vendor for an assisted order (OF-05: the operator approves payment).
    paymentMethod: text("payment_method"),
    note: text("note"),
    // Slice 9. What an API vendor last reported for this line: confirmed, shipped or delivered.
    vendorStatus: text("vendor_status"),
    placedAt: text("placed_at").notNull(),
    shippedAt: text("shipped_at"),
    deliveredAt: text("delivered_at"),
  },
  (table) => [index("fulfillments_order_idx").on(table.orderId)],
);

// Slice 9. Access tokens for vendor APIs that issue them (CJ), so a token is refreshed rather than asked for
// again on every call. One row per vendor API, keyed by the adapter name.
export const vendorTokens = sqliteTable("vendor_tokens", {
  adapter: text("adapter").primaryKey(),
  accessToken: text("access_token").notNull(),
  accessExpiresAt: text("access_expires_at").notNull(),
  refreshToken: text("refresh_token").notNull(),
  refreshExpiresAt: text("refresh_expires_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// Slice 9. What a vendor API gave back about an order that its later calls need but its order lookup does not
// return (CJ's shipment id, which `payBalanceV2` takes). Keyed by the adapter and our own order key for the line.
export const vendorOrderData = sqliteTable(
  "vendor_order_data",
  {
    adapter: text("adapter").notNull(),
    orderKey: text("order_key").notNull(),
    data: text("data").notNull().default("{}"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.adapter, table.orderKey] })],
);

// OF-02, Slice 5. A timeout or a failed placement raises a task for the operator; the admin task inbox
// (Slice 6) is where it is answered.
export const operatorTasks = sqliteTable(
  "operator_tasks",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    detail: text("detail").notNull().default("{}"),
    status: text("status", { enum: ["open", "done"] }).notNull().default("open"),
    createdAt: text("created_at").notNull(),
    resolvedAt: text("resolved_at"),
    // Slice 6. What the operator recorded when completing the task (JSON), and who they were.
    resolution: text("resolution").notNull().default("{}"),
    resolvedBy: text("resolved_by"),
  },
  (table) => [index("operator_tasks_order_idx").on(table.orderId)],
);

// SR-01, Slice 8. A product candidate on its way from idea to listing. The lists (samples log, rubric scores,
// checklist, photo files) are JSON text, validated by the shared schema whenever they are written. Photos are
// R2 objects under candidates/<id>/. Costs are integer cents (CT-02). `product_id` is set once an approved
// candidate has been turned into a product draft (SR-03).
export const candidates = sqliteTable(
  "candidates",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    platform: text("platform", { enum: PLATFORMS }).notNull(),
    sourceUrl: text("source_url").notNull().default(""),
    status: text("status", { enum: CANDIDATE_STATUSES }).notNull().default("idea"),
    trendNotes: text("trend_notes").notNull().default(""),
    samples: text("samples").notNull().default("[]"),
    rubric: text("rubric").notNull().default("{}"),
    rubricNotes: text("rubric_notes").notNull().default(""),
    checklist: text("checklist").notNull().default("{}"),
    photos: text("photos").notNull().default("[]"),
    supplierCostCents: integer("supplier_cost_cents").notNull().default(0),
    agentFeeCents: integer("agent_fee_cents").notNull().default(0),
    shippingCents: integer("shipping_cents").notNull().default(0),
    dutyCents: integer("duty_cents").notNull().default(0),
    packagingCents: integer("packaging_cents").notNull().default(0),
    targetPriceCents: integer("target_price_cents").notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    listingTitle: text("listing_title").notNull().default(""),
    listingDescription: text("listing_description").notNull().default(""),
    productId: text("product_id"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("candidates_status_idx").on(table.status)],
);

// Slice 10. A customer's report of a problem with an order (damaged, not as described, missing, never
// arrived), sent from the status page. The optional photo is a private R2 object under issues/<id>/ that
// only the back office can read. Each report has one operator task; the task's outcome is a refund, a partial
// refund or a reshipment (or none, if declined).
export const issueReports = sqliteTable(
  "issue_reports",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull(),
    photoFile: text("photo_file"),
    status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
    outcome: text("outcome"),
    taskId: text("task_id"),
    createdAt: text("created_at").notNull(),
    resolvedAt: text("resolved_at"),
  },
  (table) => [index("issue_reports_order_idx").on(table.orderId)],
);

// Slice 10. A message from the contact form. The operator is also told by email and webhook; the row is the
// record when neither is set up.
export const contactMessages = sqliteTable(
  "contact_messages",
  {
    id: text("id").primaryKey(),
    brandSlug: text("brand_slug").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    orderNumber: text("order_number"),
    message: text("message").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("contact_messages_brand_idx").on(table.brandSlug)],
);
