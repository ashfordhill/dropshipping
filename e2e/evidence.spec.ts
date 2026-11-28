import { expect, test } from "@playwright/test";
import { buyAndShip, demoPhotoPng } from "./support/orders";

// Review screenshots for .docs/evidence. Run on demand:
//   EVIDENCE=1 npx playwright test evidence
// Device scale factor 1 and viewport-only captures make each PNG exactly 390x844 or 1440x900.
test.use({ deviceScaleFactor: 1 });
test.skip(!process.env.EVIDENCE, "set EVIDENCE=1 to capture review screenshots");

const PAGES = [
  { dir: "02-brand-kit", brand: "demo", host: "demo.localhost", path: "/", file: "home", ready: "h1" },
  { dir: "02-brand-kit", brand: "demo-alt", host: "demo-alt.localhost", path: "/", file: "home", ready: "h1" },
  { dir: "02-brand-kit", brand: "demo", host: "demo.localhost", path: "/policies/returns", file: "returns", ready: "h1" },
  { dir: "02-brand-kit", brand: "demo-alt", host: "demo-alt.localhost", path: "/policies/returns", file: "returns", ready: "h1" },
  // Slice 3: catalog
  { dir: "03-catalog", brand: "demo", host: "demo.localhost", path: "/collections/desk-toys", file: "collection", ready: "ul[aria-label] img" },
  { dir: "03-catalog", brand: "demo-alt", host: "demo-alt.localhost", path: "/collections/desk-accessories", file: "collection", ready: "ul[aria-label] img" },
  { dir: "03-catalog", brand: "demo", host: "demo.localhost", path: "/products/orbit-spinner", file: "product", ready: "h1" },
  { dir: "03-catalog", brand: "demo-alt", host: "demo-alt.localhost", path: "/products/glow-desk-lamp", file: "product", ready: "h1" },
  { dir: "03-catalog", brand: "demo", host: "demo.localhost", path: "/search?q=lamp", file: "search", ready: "ul[aria-label] img" },
  { dir: "03-catalog", brand: "demo-alt", host: "demo-alt.localhost", path: "/products/nope", file: "not-found", ready: "h1" },
  // Slice 11: policy pages from the templates
  { dir: "11-go-live", brand: "demo", host: "demo.localhost", path: "/policies/shipping", file: "shipping-policy", ready: "h1" },
  { dir: "11-go-live", brand: "demo-alt", host: "demo-alt.localhost", path: "/policies/shipping", file: "shipping-policy", ready: "h1" },
  { dir: "11-go-live", brand: "demo", host: "demo.localhost", path: "/policies/privacy", file: "privacy-policy", ready: "h1" },
  { dir: "11-go-live", brand: "demo-alt", host: "demo-alt.localhost", path: "/policies/privacy", file: "privacy-policy", ready: "h1" },
];

for (const entry of PAGES) {
  test(`${entry.dir} ${entry.brand} ${entry.file}`, async ({ page }, info) => {
    await page.goto(`http://${entry.host}:8787${entry.path}`);
    await page.locator(entry.ready).first().waitFor();
    // Wait for every image on the page so the pictures are in the shot.
    await page.waitForFunction(() => [...document.images].every((img) => img.complete));
    const size = info.project.name === "mobile" ? "390x844" : "1440x900";
    await page.screenshot({ path: `.docs/evidence/${entry.dir}/${entry.brand}-${entry.file}-${size}.png`, fullPage: false });
  });
}

// Slice 4: cart, fake checkout, success, order lookup and the email outbox, in both demo brands.
const FLOWS = [
  { brand: "demo", host: "demo.localhost", slug: "orbit-spinner", product: "Orbit spinner", name: "Sunny Demo Co." },
  { brand: "demo-alt", host: "demo-alt.localhost", slug: "glow-desk-lamp", product: "Glow desk lamp", name: "Slate Demo Studio" },
];

for (const flow of FLOWS) {
  test(`04-cart-checkout ${flow.brand} flow`, async ({ page }, info) => {
    const size = info.project.name === "mobile" ? "390x844" : "1440x900";
    const shot = async (file: string) => {
      await page.waitForFunction(() => [...document.images].every((img) => img.complete));
      await page.screenshot({ path: `.docs/evidence/04-cart-checkout/${flow.brand}-${file}-${size}.png`, fullPage: false });
    };
    const base = `http://${flow.host}:8787`;
    const email = `evidence-${flow.brand}@example.test`;

    await page.goto(`${base}/products/${flow.slug}`);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await page.getByText("Added to your cart.").waitFor();
    await page.getByRole("link", { name: "View cart" }).click();
    await page.getByRole("list", { name: "Cart items" }).getByRole("img").first().waitFor();
    await shot("cart");

    await page.getByRole("button", { name: "Checkout" }).click();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Full name").fill("Sam Shopper");
    await page.getByLabel("Address").fill("1 Demo Way");
    await page.getByLabel("City").fill("Springfield");
    await page.getByLabel("State").fill("IL");
    await page.getByLabel("ZIP code").fill("62701");
    await shot("fake-checkout");
    await page.getByRole("button", { name: /^Pay / }).click();

    const order = page.getByText(/^Order number [A-Z]+-\d+$/);
    await order.waitFor();
    await shot("success");
    const number = (await order.textContent())!.replace("Order number ", "");

    await page.getByRole("link", { name: "Check order status" }).click();
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Look up order" }).click();
    const heading = page.getByRole("heading", { level: 2, name: `Order ${number}` });
    await heading.waitFor();
    await heading.scrollIntoViewIfNeeded();
    await shot("order-lookup");

    await page.goto(`${base}/dev/outbox`);
    await page.getByRole("heading", { level: 2, name: `Your ${flow.name} order ${number}` }).waitFor();
    await shot("outbox");
  });
}

// Slice 5: a shipped order on the status page, the shipping email, and the cancel page, in both demo brands.
for (const flow of FLOWS) {
  test(`05-order-workflow ${flow.brand} flow`, async ({ page, request }, info) => {
    const size = info.project.name === "mobile" ? "390x844" : "1440x900";
    const shot = async (file: string) => {
      await page.waitForFunction(() => [...document.images].every((img) => img.complete));
      await page.screenshot({ path: `.docs/evidence/05-order-workflow/${flow.brand}-${file}-${size}.png`, fullPage: false });
    };
    const base = `http://${flow.host}:8787`;
    const email = `evidence5-${flow.brand}-${info.project.name}@example.test`;
    await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.3.${info.project.name === "mobile" ? 1 : 2}.${flow.brand === "demo" ? 1 : 2}` });

    await page.goto(`${base}/products/${flow.slug}`);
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
    const order = page.getByText(/^Order number [A-Z]+-\d+$/);
    await order.waitFor();
    const number = (await order.textContent())!.replace("Order number ", "");

    let shipped = false;
    for (let i = 0; i < 60 && !shipped; i++) {
      await request.post(`${base}/api/dev/orders/${number}/vendor-events`, { data: { stage: "shipped" } });
      const lookup = await request.post(`${base}/api/orders/lookup`, { data: { orderNumber: number, email }, headers: { "cf-connecting-ip": "10.3.9.9" } });
      shipped = ((await lookup.json()) as { status?: string }).status === "shipped";
      if (!shipped) await page.waitForTimeout(500);
    }

    await page.goto(`${base}/orders/lookup?number=${number}`);
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Look up order" }).click();
    const heading = page.getByRole("heading", { level: 2, name: `Order ${number}` });
    await heading.waitFor();
    await page.getByRole("heading", { level: 3, name: "History" }).scrollIntoViewIfNeeded();
    await shot("order-shipped");

    await page.goto(`${base}/dev/outbox`);
    await page.getByRole("heading", { level: 2, name: new RegExp(`${number} has shipped`) }).first().waitFor();
    await page.getByRole("heading", { level: 2, name: new RegExp(`${number} has shipped`) }).first().scrollIntoViewIfNeeded();
    await shot("shipping-email");

    await page.goto(`${base}/orders/cancel?order=${number}&token=example-link-token-0123456789`);
    await page.getByRole("button", { name: "Cancel and refund my order" }).waitFor();
    await shot("cancel-page");
  });
}

// Slice 6: the back office, in the demo brand: the task inbox, an assisted order's task with its bilingual
// message, the order record after the operator has worked, the product editor with a publish error, vendors,
// and the brand editor with its live preview.
test("06-admin back office", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const size = info.project.name === "mobile" ? "390x844" : "1440x900";
  const base = "http://demo.localhost:8787";
  const tag = `ev-${info.project.name}-${Date.now().toString(36)}`;
  const shot = async (file: string) => {
    await page.waitForFunction(() => [...document.images].every((img) => img.complete));
    await page.screenshot({ path: `.docs/evidence/06-admin/demo-${file}-${size}.png`, fullPage: false });
  };
  const vendorId = `ev-vendor-${tag}`;
  const sku = `EV-${tag}`.toUpperCase();
  await request.post(`${base}/api/admin/products`, {
    data: { slug: `ev-${tag}`, title: "Evidence lantern", description: "A made-up lantern.", status: "live", shippingProfileId: "tracked-ddp", variants: [{ sku, title: "Warm", priceCents: 2999 }], brands: ["demo"], ageGradeMin: 14, batteries: "none", magnets: false, smallParts: false, containsPlantMaterial: false, cpscRegulated: false, hsCode: "9405.42", countryOfOrigin: "CN" },
  });
  await request.post(`${base}/api/admin/vendors`, { data: { id: vendorId, name: "Demo Assisted Vendor" } });
  await request.post(`${base}/api/admin/offers`, { data: { id: `${vendorId}-o`, vendorId, variantId: sku, priority: 0, adapter: "assisted", adapterConfig: '{"channel":"wechat"}', vendorSku: "WX-01", costCents: 1200 } });

  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.4.${info.project.name === "mobile" ? 1 : 2}.7` });
  await page.goto(`${base}/products/ev-${tag}`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("link", { name: "View cart" }).click();
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.getByLabel("Email").fill(`evidence-${tag}@example.test`);
  await page.getByLabel("Full name").fill("Sam Shopper");
  await page.getByLabel("Address").fill("1 Demo Way");
  await page.getByLabel("City").fill("Springfield");
  await page.getByLabel("State").fill("IL");
  await page.getByLabel("ZIP code").fill("62701");
  await page.getByRole("button", { name: /^Pay / }).click();
  const number = (await page.getByText(/^Order number [A-Z]+-\d+$/).textContent())!.replace("Order number ", "");

  const open = async (title: RegExp) => {
    await page.goto(`${base}/admin/#/tasks`);
    await page.getByRole("textbox", { name: "Order or task" }).fill(number);
    await page.waitForURL(new RegExp(`q%22%3A%22${number}`));
    await page.getByRole("row", { name: title }).click();
  };
  for (let i = 0; i < 120; i++) {
    const list = (await (await request.get(`${base}/api/admin/tasks?filter=${encodeURIComponent(JSON.stringify({ q: number, status: "open" }))}`)).json()) as { total: number };
    if (list.total > 0) break;
    await page.waitForTimeout(500);
  }
  await page.goto(`${base}/admin/#/tasks`);
  await page.getByRole("textbox", { name: "Order or task" }).fill(number);
  await page.waitForURL(new RegExp(`q%22%3A%22${number}`));
  await page.getByRole("row", { name: new RegExp(`Place 1 × Evidence lantern.*${number}`) }).waitFor();
  await shot("task-inbox");
  await page.getByRole("row", { name: new RegExp(`Place 1 × Evidence lantern.*${number}`) }).click();
  await page.waitForURL(/\/show$/);
  await page.getByRole("textbox", { name: "Message in Chinese", exact: true }).waitFor();
  await shot("task-place-order");
  await page.getByLabel(/Vendor order number/).fill("WX-90210");
  await page.getByLabel(/What you paid the vendor/).fill("11.50");
  await page.getByLabel(/How you paid/).click();
  await page.getByRole("option", { name: "WeChat Pay" }).click();
  await page.getByRole("button", { name: "Confirm the vendor order" }).click();
  await page.getByText(/Recorded\./).waitFor();
  await open(new RegExp(`Enter tracking for Evidence lantern.*${number}`));
  await page.getByLabel("Carrier").fill("Demo Post");
  await page.getByLabel("Tracking number").fill("DP-EVIDENCE-1");
  await shot("task-tracking");
  await page.getByRole("button", { name: "Save tracking" }).click();
  await page.getByText(/Tracking saved/).waitFor();

  const orderId = ((await (await request.get(`${base}/api/admin/orders?filter=${encodeURIComponent(JSON.stringify({ q: number }))}`)).json()) as { data: { id: string }[] }).data[0]!.id;
  for (let i = 0; i < 60; i++) {
    const status = ((await (await request.get(`${base}/api/admin/orders/${orderId}`)).json()) as { data: { status: string } }).data.status;
    if (status === "shipped") break;
    await page.waitForTimeout(500);
  }
  await page.goto(`${base}/admin/#/orders/${orderId}/show`);
  await page.getByRole("list", { name: "Timeline" }).waitFor();
  await shot("order-record");

  const blocked = `ev-blocked-${tag}`;
  await request.post(`${base}/api/admin/products`, { data: { slug: blocked, title: "Blocked lamp", description: "Half filled.", status: "draft", shippingProfileId: "tracked-ddp", variants: [{ sku: blocked.toUpperCase(), title: "One", priceCents: 1000 }], brands: ["demo"] } });
  await page.goto(`${base}/admin/#/products/${blocked}`);
  await page.getByLabel("Status").click();
  await page.getByRole("option", { name: "Live" }).click();
  await page.getByRole("listbox").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Save" }).dispatchEvent("click");
  await page.getByText("HS code is required before publishing.").waitFor();
  await page.getByText("HS code is required before publishing.").scrollIntoViewIfNeeded();
  await shot("product-publish-blocked");

  await page.goto(`${base}/admin/#/vendors`);
  await page.getByRole("cell", { name: "Demo Vendor A" }).waitFor();
  await shot("vendors");

  await page.goto(`${base}/admin/#/brands/demo/edit`);
  await page.getByRole("region", { name: "Preview of Sunny Demo Co." }).waitFor();
  await shot("brand-editor-preview");
});

test("08-sourcing board, margin and product draft", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const size = info.project.name === "mobile" ? "390x844" : "1440x900";
  const base = "http://demo.localhost:8787";
  const tag = `ev-${info.project.name}-${Date.now().toString(36)}`;
  const shot = async (file: string) => {
    await page.waitForFunction(() => [...document.images].every((img) => img.complete));
    await page.screenshot({ path: `.docs/evidence/08-sourcing/demo-${file}-${size}.png`, fullPage: false });
  };
  const ticked = { noPlantMaterial: true, noKnockoff: true };
  const make = async (data: Record<string, unknown>) => {
    const out = await request.post(`${base}/api/admin/candidates`, { data });
    return ((await out.json()) as { data: { id: string } }).data.id;
  };
  const fan = { title: `Pocket desk fan ${tag}`, platform: "1688", trendNotes: "Selling well in short videos. Quiet, USB powered.", supplierCostCents: 600, agentFeeCents: 100, shippingCents: 1000, packagingCents: 50, targetPriceCents: 3999 };
  await make({ ...fan, status: "researching", rubric: { demand: 4, uniqueness: 3 } });
  await make({ title: `Magnetic cable clip ${tag}`, platform: "tiktok", status: "idea", supplierCostCents: 150, shippingCents: 500, targetPriceCents: 1200 });
  await make({ title: `Mini desk lamp ${tag}`, platform: "alibaba", status: "sampling", supplierCostCents: 900, agentFeeCents: 100, shippingCents: 900, packagingCents: 50, targetPriceCents: 2999, samples: [{ label: "First sample", status: "in_transit", trackingNumber: "TRK-DEMO-1", date: "2026-11-20" }] });
  const approved = await make({ ...fan, title: `Stackable desk tray ${tag}`, checklist: ticked, status: "approved", listingTitle: "Stackable Desk Tray", listingDescription: "A small tray that stacks, for a tidy desk." });
  const losing = await make({ ...fan, title: `Thin margin gadget ${tag}`, platform: "aliexpress", targetPriceCents: 1800, status: "evaluating" });
  const vendorId = `ev-src-vendor-${tag}`;
  await request.post(`${base}/api/admin/vendors`, { data: { id: vendorId, name: "Demo Source Vendor" } });

  await page.goto(`${base}/admin/#/candidates`);
  await page.getByRole("region", { name: "Candidate board" }).waitFor();
  await shot("board");

  await page.goto(`${base}/admin/#/candidates/${losing}`);
  await page.getByLabel(/Selling price/).waitFor();
  await page.getByRole("table", { name: "Margin" }).getByText("$18.00").waitFor();
  await page.getByRole("table", { name: "Margin" }).scrollIntoViewIfNeeded();
  await page.getByRole("alert").first().waitFor();
  await shot("margin-warning");

  await page.goto(`${base}/admin/#/candidates/${approved}`);
  await page.getByRole("table", { name: "Margin" }).getByText("$39.99").waitFor();
  await page.getByRole("table", { name: "Margin" }).scrollIntoViewIfNeeded();
  await shot("margin");
  await page.getByRole("heading", { name: "Make a product draft" }).scrollIntoViewIfNeeded();
  await shot("convert");

  const slug = `ev-tray-${tag}`;
  await request.post(`${base}/api/admin/candidates/${approved}/convert`, { data: { slug, sku: `TRAY-${tag}`.toUpperCase(), vendorId, shippingProfileId: "tracked-ddp", brands: ["demo"] } });
  await page.goto(`${base}/admin/#/products/${slug}`);
  await page.getByRole("heading", { name: "Edit product" }).waitFor();
  await page.getByLabel(/^Title/).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByLabel(/^Status/).scrollIntoViewIfNeeded();
  await shot("product-draft");
});

test("09-vendor-apis approval and auto-pay", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const size = info.project.name === "mobile" ? "390x844" : "1440x900";
  const base = "http://demo.localhost:8787";
  const tag = `ev9-${info.project.name}-${Date.now().toString(36)}`;
  const sku = `EV-${tag}`.toUpperCase();
  const vendorId = `ev9-vendor-${tag}`;
  const shot = async (file: string) => {
    await page.waitForFunction(() => [...document.images].every((img) => img.complete));
    await page.screenshot({ path: `.docs/evidence/09-vendor-apis/demo-${file}-${size}.png`, fullPage: false });
  };
  await request.post(`${base}/api/admin/products`, {
    data: { slug: `ev9-${tag}`, title: "Evidence lantern", description: "A made-up lantern.", status: "live", shippingProfileId: "tracked-ddp", variants: [{ sku, title: "Warm", priceCents: 2999 }], brands: ["demo"], ageGradeMin: 14, batteries: "none", magnets: false, smallParts: false, containsPlantMaterial: false, cpscRegulated: false, hsCode: "9405.42", countryOfOrigin: "CN" },
  });
  await request.post(`${base}/api/admin/vendors`, { data: { id: vendorId, name: "Demo CJ Vendor" } });
  await request.post(`${base}/api/admin/offers`, { data: { id: `${vendorId}-o`, vendorId, variantId: sku, priority: 0, adapter: "cj", adapterConfig: '{"logisticName":"Demo Packet","fromCountryCode":"CN"}', vendorSku: "VID-DEMO-LANTERN", costCents: 640 } });

  // The vendor screen: auto-pay off by default, then switched on with a limit.
  await page.goto(`${base}/admin/#/vendors/${vendorId}`);
  await page.getByLabel("Pay this vendor automatically").waitFor();
  await page.getByLabel("Pay this vendor automatically").scrollIntoViewIfNeeded();
  await shot("vendor-auto-pay-off");

  // An order for it waits for approval.
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.7.${info.project.name === "mobile" ? 1 : 2}.9` });
  await page.goto(`${base}/products/ev9-${tag}`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("link", { name: "View cart" }).click();
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.getByLabel("Email").fill(`evidence-${tag}@example.test`);
  await page.getByLabel("Full name").fill("Sam Shopper");
  await page.getByLabel("Address").fill("1 Demo Way");
  await page.getByLabel("City").fill("Springfield");
  await page.getByLabel("State").fill("IL");
  await page.getByLabel("ZIP code").fill("62701");
  await page.getByRole("button", { name: /^Pay / }).click();
  const number = (await page.getByText(/^Order number [A-Z]+-\d+$/).textContent())!.replace("Order number ", "");
  for (let i = 0; i < 120; i++) {
    const list = (await (await request.get(`${base}/api/admin/tasks?filter=${encodeURIComponent(JSON.stringify({ q: number, status: "open" }))}`)).json()) as { total: number };
    if (list.total > 0) break;
    await page.waitForTimeout(500);
  }
  await page.goto(`${base}/admin/#/tasks`);
  await page.getByRole("textbox", { name: "Order or task" }).fill(number);
  await page.waitForURL(new RegExp(`q%22%3A%22${number}`));
  await page.getByRole("row", { name: new RegExp(`Approve paying CJ for 1 × Evidence lantern.*${number}`) }).waitFor();
  await shot("task-inbox-approval");
  await page.getByRole("row", { name: new RegExp(`Approve paying CJ for 1 × Evidence lantern.*${number}`) }).click();
  await page.getByRole("heading", { level: 2, name: "May we pay Demo CJ Vendor?" }).waitFor();
  await shot("task-approve-payment");
  await page.getByRole("button", { name: "Approve payment" }).click();
  await page.getByText(/Approved\. The vendor has been paid/).waitFor();

  const orderId = ((await (await request.get(`${base}/api/admin/orders?filter=${encodeURIComponent(JSON.stringify({ q: number }))}`)).json()) as { data: { id: string }[] }).data[0]!.id;
  await page.goto(`${base}/admin/#/orders/${orderId}/show`);
  await page.getByRole("list", { name: "Timeline" }).waitFor();
  await shot("order-record-paid");

  // Switch auto-pay on; the list shows the rule.
  await request.put(`${base}/api/admin/vendors/${vendorId}`, { data: { name: "Demo CJ Vendor", autoPay: true, autoPayLimitCents: 2500 } });
  await page.goto(`${base}/admin/#/vendors/${vendorId}`);
  await page.getByLabel("Pay this vendor automatically").waitFor();
  await page.getByLabel("Pay this vendor automatically").scrollIntoViewIfNeeded();
  await shot("vendor-auto-pay-on");
  await page.goto(`${base}/admin/#/vendors`);
  await page.getByRole("cell", { name: "Demo CJ Vendor" }).first().waitFor();
  await shot("vendors-list");
});

// Slice 10: after-purchase support, demo brand.
test("10-support report, refund and contact form", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const size = info.project.name === "mobile" ? "390x844" : "1440x900";
  const base = "http://demo.localhost:8787";
  const tag = `ev10-${info.project.name}-${Date.now().toString(36)}`;
  const email = `evidence-${tag}@example.test`;
  const shot = async (file: string) => {
    await page.waitForFunction(() => [...document.images].every((img) => img.complete));
    await page.screenshot({ path: `.docs/evidence/10-support/demo-${file}-${size}.png`, fullPage: false });
  };
  const number = await buyAndShip(page, request, base, { email, ip: `10.8.${info.project.name === "mobile" ? 1 : 2}.${Math.floor(Math.random() * 200) + 1}` });
  const lookUp = async () => {
    await page.goto(`${base}/orders/lookup?number=${number}`);
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Look up order" }).click();
    await page.getByText("Status: Shipped").waitFor();
  };

  // The report form on the status page, filled in with a photo.
  await lookUp();
  await page.getByRole("combobox", { name: /What went wrong/ }).click();
  await page.getByRole("option", { name: "It arrived damaged or broken" }).click();
  await page.locator('li[data-value="wrong_item"]').waitFor({ state: "detached" });
  await page.getByLabel(/Describe the problem/).fill("The spinner arrived with a cracked arm.");
  await page.getByLabel("Photo of the problem").setInputFiles({ name: "cracked-arm.png", mimeType: "image/png", buffer: demoPhotoPng() });
  await page.getByRole("heading", { name: "Something wrong with this order?" }).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -40));
  await shot("report-form");
  await page.getByRole("button", { name: "Send report" }).click();
  await page.getByRole("status").waitFor();
  await shot("report-sent");

  // The operator's task: the report, the photo, the choices.
  await page.goto(`${base}/admin/#/tasks`);
  await page.getByRole("textbox", { name: "Order or task" }).fill(number);
  await page.waitForURL(new RegExp(`q%22%3A%22${number}`));
  await expect(page.getByRole("row", { name: /Customer reported a problem/ })).toHaveCount(1);
  await page.getByRole("row", { name: /Customer reported a problem/ }).click();
  await page.getByRole("img", { name: "The customer's photo of the problem" }).waitFor();
  await page.waitForFunction(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0));
  await shot("task-report");
  await page.getByRole("heading", { level: 2, name: "How do you want to settle it?" }).scrollIntoViewIfNeeded();
  await page.getByRole("combobox", { name: "Outcome" }).click();
  await page.getByRole("option", { name: "Refund part of it" }).click();
  await page.getByLabel(/Amount to refund/).fill("5.00");
  await page.getByRole("heading", { level: 2, name: "How do you want to settle it?" }).scrollIntoViewIfNeeded();
  await shot("task-partial-refund");
  await page.getByRole("button", { name: "Refund this amount" }).click();
  await page.getByText("Partly refunded. The customer has been emailed.").waitFor();

  // What the customer sees afterwards.
  await lookUp();
  await page.getByRole("heading", { name: "History" }).scrollIntoViewIfNeeded();
  await shot("order-after-refund");

  // The contact form.
  await page.goto(`${base}/policies/contact`);
  await page.getByLabel("Your name").fill("Sam Shopper");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("textbox", { name: "Message" }).fill("Where can I find the care instructions for the spinner?");
  await page.getByRole("heading", { name: "Send us a message" }).scrollIntoViewIfNeeded();
  await shot("contact-form");
});
