import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// OF-03, OF-05: an order for a product whose vendor is an API vendor (CJ, here a made-up CJ server) does not
// pay the vendor until the operator approves it in the task inbox. The back office is reached through the
// development bypass; the made-up CJ server (e2e/support/cj-stand-in.mjs) remembers what it was asked.
const base = "http://demo.localhost:8787";
const cjState = "http://127.0.0.1:8790/__state";
/** The made-up CJ server's status for each of our orders that starts with `number` ("UNPAID" until paid). */
async function cjStatuses(request: APIRequestContext, number: string): Promise<string[]> {
  const state = (await (await request.get(cjState)).json()) as { byNumber: Record<string, string> };
  return Object.entries(state.byNumber).filter(([key]) => key.startsWith(`${number}-`)).map(([, status]) => status);
}
test.setTimeout(90_000);

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations).toEqual([]);
}

async function makeCjProduct(request: APIRequestContext, tag: string, vendorExtras: Record<string, unknown>) {
  const sku = `CJ-${tag}`.toUpperCase();
  const vendorId = `cj-vendor-${tag}`;
  const product = await request.post(`${base}/api/admin/products`, {
    data: { slug: `cj-${tag}`, title: "API lantern", description: "A made-up lantern a vendor API ships.", status: "live", shippingProfileId: "tracked-ddp", variantLabel: "Finish", variants: [{ sku, title: "Warm", priceCents: 2999, currency: "USD" }], brands: ["demo"], collections: [], ageGradeMin: 14, batteries: "none", magnets: false, smallParts: false, containsPlantMaterial: false, cpscRegulated: false, hsCode: "9405.42", countryOfOrigin: "CN" },
  });
  expect(product.status()).toBe(201);
  expect((await request.post(`${base}/api/admin/vendors`, { data: { id: vendorId, name: "Demo CJ Vendor", ...vendorExtras } })).status()).toBe(201);
  const offer = await request.post(`${base}/api/admin/offers`, {
    data: { id: `${vendorId}-offer`, vendorId, variantId: sku, priority: 0, adapter: "cj", adapterConfig: '{"logisticName":"Demo Packet","fromCountryCode":"CN"}', vendorSku: "VID-DEMO-LANTERN", costCents: 640 },
  });
  expect(offer.status()).toBe(201);
  return `cj-${tag}`;
}

async function buy(page: Page, slug: string, email: string, address: string) {
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": address });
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
  return (await page.getByText(/^Order number [A-Z]+-\d+$/).textContent())!.replace("Order number ", "");
}

const openTasks = (request: APIRequestContext, number: string) =>
  request.get(`${base}/api/admin/tasks?filter=${encodeURIComponent(JSON.stringify({ q: number, status: "open" }))}`).then(async (r) => (await r.json()) as { total: number; data: { id: string; kind: string }[] });

test("an order for a vendor API waits for the operator's approval before the vendor is paid", async ({ page, request }, info) => {
  const tag = `${info.project.name}-${Date.now().toString(36)}`;
  const slug = await makeCjProduct(request, tag, {});
  const number = await buy(page, slug, `cj-${tag}@example.test`, `10.5.${info.project.name === "mobile" ? 1 : 2}.${Math.floor(Math.random() * 200) + 1}`);

  // The order is with the operator, as a question. The vendor holds an unpaid order and has been paid nothing.
  await expect.poll(async () => (await openTasks(request, number)).data.map((t) => t.kind), { timeout: 60_000 }).toEqual(["approve_vendor_payment"]);
  expect(await cjStatuses(request, number)).toEqual(["UNPAID"]);

  await page.goto(`${base}/admin/#/tasks`);
  await page.getByRole("textbox", { name: "Order or task" }).fill(number);
  await expect(page).toHaveURL(new RegExp(`q%22%3A%22${number}`));
  await page.getByRole("row", { name: new RegExp(`Approve paying CJ for 1 × API lantern.*${number}`) }).click();
  await expect(page.getByRole("heading", { level: 2, name: "May we pay Demo CJ Vendor?" })).toBeVisible();
  await expect(page.getByText("Auto-pay is off for this vendor.")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Approve payment" }).click();
  await expect(page.getByText(/Approved\. The vendor has been paid/)).toBeVisible();
  expect(await cjStatuses(request, number)).toEqual(["UNSHIPPED"]);
  expect((await openTasks(request, number)).total).toBe(0);

  // The order record shows the vendor order and how it was paid.
  const orderId = ((await (await request.get(`${base}/api/admin/orders?filter=${encodeURIComponent(JSON.stringify({ q: number }))}`)).json()) as { data: { id: string }[] }).data[0]!.id;
  await page.goto(`${base}/admin/#/orders/${orderId}/show`);
  await expect(page.getByRole("table", { name: "Vendor orders" })).toContainText(/CJ-E2E-\d+/);
  await expect(page.getByRole("list", { name: "Timeline" })).toContainText("after the operator approved it");
});

test("a vendor with auto-pay on and a payment within its limit is paid without asking", async ({ page, request }, info) => {
  const tag = `${info.project.name}-auto-${Date.now().toString(36)}`;
  const slug = await makeCjProduct(request, tag, { autoPay: true, autoPayLimitCents: 1000 });
  const number = await buy(page, slug, `auto-${tag}@example.test`, `10.6.${info.project.name === "mobile" ? 1 : 2}.${Math.floor(Math.random() * 200) + 1}`);
  // Created and paid in one go: no question for the operator.
  await expect.poll(() => cjStatuses(request, number), { timeout: 60_000 }).toEqual(["UNSHIPPED"]);
  expect((await openTasks(request, number)).total).toBe(0);
});

test("the vendor screen shows and saves the auto-pay rule", async ({ page, request }, info) => {
  const id = `autopay-${info.project.name}-${Date.now().toString(36)}`;
  expect((await request.post(`${base}/api/admin/vendors`, { data: { id, name: "Auto-pay Demo Vendor" } })).status()).toBe(201);
  await page.goto(`${base}/admin/#/vendors/${id}`);
  await expect(page.getByLabel("Pay this vendor automatically")).not.toBeChecked();
  await page.getByLabel("Pay this vendor automatically").check();
  await page.getByLabel(/Auto-pay limit for each payment/).fill("2500");
  await page.getByRole("button", { name: "Save" }).dispatchEvent("click");
  await expect.poll(async () => ((await (await request.get(`${base}/api/admin/vendors/${id}`)).json()) as { data: { autoPay: boolean; autoPayLimitCents: number } }).data).toMatchObject({ autoPay: true, autoPayLimitCents: 2500 });
});
