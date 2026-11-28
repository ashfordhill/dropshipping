import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// AD-01, AD-02, OF-04: a fake order for a product that a person fills places (an assisted vendor) opens a
// task; the operator confirms it in the back office and enters tracking; the customer sees the tracking.
// The back office is reached through the development bypass here; the Access token check has its own tests.
const base = "http://demo.localhost:8787";
// The back office is a large page and these run beside other browsers; give each test room.
test.setTimeout(60_000);

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations).toEqual([]);
}

/** Finds a task for an order in the inbox and opens it. The filter applies a moment after typing. */
async function openTask(page: Page, number: string, title: RegExp) {
  await page.goto(`${base}/admin/#/tasks`);
  await page.getByRole("textbox", { name: "Order or task" }).fill(number);
  await expect(page).toHaveURL(new RegExp(`q%22%3A%22${number}`));
  const row = page.getByRole("row", { name: title });
  await expect(row).toHaveCount(1);
  await row.click();
}

/** A live made-up product whose only vendor offer is assisted, made through the admin API itself. */
async function makeAssistedProduct(request: APIRequestContext, tag: string) {
  const slug = `assisted-${tag}`;
  const vendorId = `assisted-vendor-${tag}`;
  const product = await request.post(`${base}/api/admin/products`, {
    data: {
      slug,
      title: "Assisted lantern",
      description: "A made-up lantern that a person orders from the vendor by hand.",
      status: "live",
      shippingProfileId: "tracked-ddp",
      variantLabel: "Finish",
      variants: [{ sku: `AST-${tag}`.toUpperCase(), title: "Warm", priceCents: 2999, currency: "USD" }],
      brands: ["demo"],
      collections: [],
      ageGradeMin: 14,
      batteries: "none",
      magnets: false,
      smallParts: false,
      containsPlantMaterial: false,
      cpscRegulated: false,
      hsCode: "9405.42",
      countryOfOrigin: "CN",
    },
  });
  expect(product.status()).toBe(201);
  expect((await request.post(`${base}/api/admin/vendors`, { data: { id: vendorId, name: "Demo Assisted Vendor" } })).status()).toBe(201);
  const offer = await request.post(`${base}/api/admin/offers`, {
    data: { id: `${vendorId}-offer`, vendorId, variantId: `AST-${tag}`.toUpperCase(), priority: 0, adapter: "assisted", adapterConfig: '{"channel":"wechat"}', vendorSku: "WX-LANTERN-01", costCents: 1200 },
  });
  expect(offer.status()).toBe(201);
  return slug;
}

test("a fake order creates a task; the operator confirms it and enters tracking; the customer sees tracking", async ({ page, request }, info) => {
  const tag = `${info.project.name}-${Date.now().toString(36)}`;
  const slug = await makeAssistedProduct(request, tag);
  const email = `assisted-${tag}@example.test`;
  const address = `10.3.${info.project.name === "mobile" ? 1 : 2}.${Math.floor(Math.random() * 200) + 1}`;
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": address });

  // The customer buys it.
  await page.goto(`${base}/products/${slug}`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("link", { name: "View cart" }).click();
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Full name").fill("Sam Shopper");
  await page.getByLabel("Address").fill("1 Demo Way");
  await page.getByLabel("City").fill("Springfield");
  await page.getByLabel("State").fill("IL");
  await page.getByLabel("ZIP code").fill("62701");
  await page.getByRole("button", { name: /^Pay / }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Thank you for your order" })).toBeVisible();
  const number = (await page.getByText(/^Order number [A-Z]+-\d+$/).textContent())!.replace("Order number ", "");

  // The workflow hands the order to the operator: a task, and an email about it in the outbox.
  await expect
    .poll(async () => {
      const list = await request.get(`${base}/api/admin/tasks?filter=${encodeURIComponent(JSON.stringify({ q: number, status: "open" }))}`);
      return ((await list.json()) as { total: number }).total;
    }, { timeout: 60_000 })
    .toBe(1);
  const outbox = (await (await request.get(`${base}/api/dev/outbox`)).json()) as { messages: { to: string; subject: string }[] };
  expect(outbox.messages.some((m) => m.to === "operator@example.test" && m.subject.startsWith(`[Task] ${number}:`))).toBe(true);

  // The operator finds it in the inbox.
  await openTask(page, number, new RegExp(`Place 1 × Assisted lantern.*${number}`));
  await expect(page.getByRole("heading", { level: 1, name: /Place 1 × Assisted lantern with Demo Assisted Vendor \(wechat\)/ })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message in Chinese", exact: true })).toHaveValue(/中性包装/);
  await expect(page.getByRole("textbox", { name: "Message in English", exact: true })).toHaveValue(new RegExp(number));
  await expect(page.getByRole("button", { name: "Copy Message in Chinese" })).toBeVisible();
  await expectNoAxeViolations(page);

  // They place it by hand and record it. An empty form is refused first.
  await page.getByRole("button", { name: "Confirm the vendor order" }).click();
  await expect(page.getByText("Enter the vendor's order number")).toBeVisible();
  await page.getByLabel(/Vendor order number/).fill("WX-90210");
  await page.getByLabel(/What you paid the vendor/).fill("11.50");
  await page.getByLabel(/How you paid/).click();
  await page.getByRole("option", { name: "WeChat Pay" }).click();
  await page.getByRole("button", { name: "Confirm the vendor order" }).click();
  await expect(page.getByText(/Recorded\. The order is confirmed/)).toBeVisible();

  // The next job is the tracking number.
  await openTask(page, number, new RegExp(`Enter tracking for Assisted lantern.*${number}`));
  await page.getByLabel("Carrier").fill("Demo Post");
  await page.getByLabel("Tracking number").fill(`DP-AST-${tag.slice(-5).toUpperCase()}`);
  await page.getByRole("button", { name: "Save tracking" }).click();
  await expect(page.getByText(/Tracking saved/)).toBeVisible();

  // The order record shows what the operator did.
  const orderId = ((await (await request.get(`${base}/api/admin/orders?filter=${encodeURIComponent(JSON.stringify({ q: number }))}`)).json()) as { data: { id: string }[] }).data[0]!.id;
  await expect
    .poll(async () => ((await (await request.get(`${base}/api/admin/orders/${orderId}`)).json()) as { data: { status: string } }).data.status, { timeout: 60_000 })
    .toBe("shipped");
  await page.goto(`${base}/admin/#/orders/${orderId}/show`);
  await expect(page.getByRole("heading", { level: 1, name: `Order ${number}` })).toBeVisible();
  await expect(page.getByRole("table", { name: "Vendor orders" })).toContainText("WX-90210");
  await expect(page.getByRole("list", { name: "Timeline" })).toContainText("Operator placed");

  // The customer sees tracking on the status page.
  await page.goto(`${base}/orders/lookup?number=${number}`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Look up order" }).click();
  await expect(page.getByText("Status: Shipped")).toBeVisible();
  await expect(page.getByRole("list", { name: "Tracking" })).toContainText(`Demo Post: DP-AST-${tag.slice(-5).toUpperCase()}`);
  await expectNoAxeViolations(page);
});

test("the back office lists orders, products, vendors and brands, and previews a brand live", async ({ page }) => {
  await page.goto(`${base}/admin/#/products`);
  await expect(page.getByRole("heading", { name: "Products" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "Orbit spinner", exact: true })).toBeVisible();
  await page.goto(`${base}/admin/#/vendors`);
  await expect(page.getByRole("cell", { name: "Demo Vendor A" })).toBeVisible();
  await page.goto(`${base}/admin/#/brands/demo/edit`);
  await expect(page.getByRole("heading", { level: 1, name: "Sunny Demo Co." })).toBeVisible();
  const preview = page.getByRole("region", { name: "Preview of Sunny Demo Co." });
  await expect(preview).toBeVisible();
  // Editing the name changes the preview at once; breaking the JSON keeps the last valid preview.
  await page.getByLabel("Name", { exact: true }).fill("Sunny Preview Co.");
  await expect(page.getByRole("region", { name: "Preview of Sunny Preview Co." })).toBeVisible();
  await page.getByLabel("Brand configuration").fill("{ not json");
  await expect(page.getByText("This brand cannot be saved yet:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save brand" })).toBeDisabled();
  await expect(page.getByRole("region", { name: "Preview of Sunny Preview Co." })).toBeVisible();
});

test("the back office refuses to publish a product with missing compliance data, and says what is missing", async ({ page, request }, info) => {
  const slug = `blocked-${info.project.name}-${Date.now().toString(36)}`;
  const created = await request.post(`${base}/api/admin/products`, {
    data: { slug, title: "Blocked lamp", description: "Half filled.", status: "draft", shippingProfileId: "tracked-ddp", variants: [{ sku: slug.toUpperCase(), title: "One", priceCents: 1000 }], brands: ["demo"] },
  });
  expect(created.status()).toBe(201);
  await page.goto(`${base}/admin/#/products/${slug}`);
  await expect(page.getByRole("heading", { name: "Compliance" })).toBeVisible();
  await page.getByLabel("Status").click();
  await page.getByRole("option", { name: "Live" }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
  // On a phone the form's fixed toolbar can sit under the status menu's closing backdrop; press the button itself.
  await page.getByRole("button", { name: "Save" }).dispatchEvent("click");
  await expect(page.getByText("HS code is required before publishing.")).toBeVisible();
  await expect(page.getByText("Country of origin is required before publishing.")).toBeVisible();
  // It stayed a draft: the storefront does not sell it.
  expect((await request.get(`${base}/api/catalog/products/${slug}`)).status()).toBe(404);
});
