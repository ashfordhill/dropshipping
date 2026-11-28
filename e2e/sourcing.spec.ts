import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// SR-01, SR-02, SR-03, AD-02: the operator adds a candidate, watches its margin, approves it, and turns it into
// a product draft with a vendor offer. The back office is reached through the development bypass here.
const base = "http://demo.localhost:8787";
test.setTimeout(90_000);

async function expectNoAxeViolations(page: Page) {
  // A closing menu fades out; its half-transparent text would fail the contrast check.
  await expect(page.locator(".MuiPopover-root")).toHaveCount(0);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations).toEqual([]);
}

test("a candidate goes from idea to approved and becomes a product draft with a vendor offer", async ({ page, request }, info) => {
  const tag = `${info.project.name}-${Date.now().toString(36)}`;
  const title = `Pocket desk fan ${tag}`;
  const vendorId = `src-vendor-${tag}`;
  const slug = `pocket-fan-${tag}`;
  const sku = `FAN-${tag}`.toUpperCase();
  expect((await request.post(`${base}/api/admin/vendors`, { data: { id: vendorId, name: `Demo Source Vendor ${tag}` } })).status()).toBe(201);

  // A new candidate, with the worksheet's numbers.
  await page.goto(`${base}/admin/#/candidates/create`);
  await page.getByLabel(/^Title/).fill(title);
  await page.getByLabel("Found on").click();
  await page.getByRole("option", { name: "1688" }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await page.getByLabel("Trend notes").fill("Selling well in short videos.");
  await page.getByLabel(/Selling price/).fill("3999");
  await page.getByLabel(/Supplier cost/).fill("600");
  await page.getByLabel(/Agent fee/).fill("100");
  await page.getByLabel(/DDP shipping/).fill("1000");
  await page.getByLabel(/Packaging and insert/).fill("50");
  const margin = page.getByRole("table", { name: "Margin" });
  await expect(margin).toContainText("$19.43");
  await expect(margin.getByRole("row", { name: /Break-even ROAS/ })).toContainText("2.06");
  await expect(page.getByRole("alert")).toHaveCount(0);

  // A price below cost warns at once.
  await page.getByLabel(/Selling price/).fill("1800");
  await expect(page.getByRole("alert")).toContainText("loses");
  await page.getByLabel(/Selling price/).fill("3999");
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/#\/candidates\/cand-[0-9a-f]{10}$/);
  await expect(page.getByRole("heading", { name: "Edit candidate" })).toBeVisible();

  // Approval is refused until the two required checklist items are ticked.
  await page.getByLabel("Status").click();
  await page.getByRole("option", { name: "Approved" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/before approving/).first()).toBeVisible();
  await page.getByLabel(/No seeds, soil or plant material/).check();
  await page.getByLabel(/Not a copy of a designer toy/).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Element updated/)).toBeVisible();

  // The board shows it under Approved.
  await page.goto(`${base}/admin/#/candidates`);
  await expect(page.getByRole("region", { name: "Approved" }).getByRole("link", { name: title })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("link", { name: title }).click();

  // Convert it.
  await expect(page.getByRole("heading", { level: 2, name: "Make a product draft" })).toBeVisible();
  await page.getByLabel(/Product slug/).fill(slug);
  await page.getByLabel(/^SKU/).fill(sku);
  await page.getByLabel(/^Vendor/).click();
  await page.getByRole("option", { name: `Demo Source Vendor ${tag}` }).click();
  await page.getByLabel(/Shipping profile/).click();
  await page.getByRole("option").nth(1).click();
  await page.getByLabel(/Show on this brand/).click();
  await page.getByRole("option").nth(1).click();
  await page.getByRole("button", { name: "Create product draft" }).click();

  // They land in the product editor on a draft.
  await expect(page).toHaveURL(new RegExp(`#/products/${slug}$`));
  await expect(page.getByLabel(/^Status/)).toContainText("Draft");

  const product = ((await (await request.get(`${base}/api/admin/products/${slug}`)).json()) as { data: any }).data;
  expect(product).toMatchObject({ status: "draft", title, variants: [{ sku, priceCents: 3999 }] });
  const offer = ((await (await request.get(`${base}/api/admin/offers/${vendorId}-${sku}`)).json()) as { data: any }).data;
  expect(offer).toMatchObject({ vendorId, variantId: sku, adapter: "assisted", costCents: 600 });
  // It is a draft, so the storefront does not show it, and the publish gate would still refuse it.
  expect((await request.get(`${base}/api/catalog/products/${slug}`)).status()).toBe(404);
  expect((await request.put(`${base}/api/admin/products/${slug}`, { data: { ...product, status: "live" } })).status()).toBe(422);

  // The candidate now says where it went.
  await page.goto(`${base}/admin/#/candidates`);
  await expect(page.getByRole("region", { name: "Product draft made" }).getByRole("link", { name: title })).toBeVisible();
});
