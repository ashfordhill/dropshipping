import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// AQ-02, OF-07, OF-08: an order placed through fake checkout is confirmed and shipped by the made-up
// vendor (the development route sends the events a real adapter would), and the customer sees "Shipped"
// with tracking on the order status page. Both demo brands.
const origin = (host: string) => `http://${host}:8787`;

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations).toEqual([]);
}

const brands = [
  { name: "Sunny Demo Co.", host: "demo.localhost", prefix: "SUN", product: "Orbit spinner", slug: "orbit-spinner" },
  { name: "Slate Demo Studio", host: "demo-alt.localhost", prefix: "SLT", product: "Glow desk lamp", slug: "glow-desk-lamp" },
] as const;

for (const brand of brands) {
  test.describe(brand.name, () => {
    const base = origin(brand.host);

    test("an order reaches Shipped on the status page, with tracking and history", async ({ page, request }, info) => {
      const email = `ship-${info.project.name}-${brand.prefix.toLowerCase()}@example.test`;
      // The order lookup is rate-limited per client address (OF-07). Give this test its own address.
      const address = `10.2.${info.project.name === "mobile" ? 1 : 2}.${brand.prefix === "SUN" ? 1 : 2}`;
      await page.setExtraHTTPHeaders({ "cf-connecting-ip": address });
      await page.goto(`${base}/products/${brand.slug}`);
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
      const number = (await page.getByText(new RegExp(`^Order number ${brand.prefix}-\\d+$`)).textContent())!.replace("Order number ", "");

      // The workflow places the order with the made-up vendor and waits for it. Play the vendor.
      await expect
        .poll(async () => {
          const sent = await request.post(`${base}/api/dev/orders/${number}/vendor-events`, { data: { stage: "shipped" } });
          return sent.status();
        })
        .toBe(200);
      await expect
        .poll(async () => {
          const response = await request.post(`${base}/api/orders/lookup`, { data: { orderNumber: number, email }, headers: { "cf-connecting-ip": address } });
          return ((await response.json()) as { status?: string }).status;
        }, { timeout: 60_000 })
        .toBe("shipped");

      await page.goto(`${base}/orders/lookup?number=${number}`);
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: "Look up order" }).click();
      await expect(page.getByText("Status: Shipped")).toBeVisible();
      await expect(page.getByRole("list", { name: "Tracking" })).toContainText("Demo Post: DP");
      await expect(page.getByRole("list", { name: "Order history" })).toContainText("Shipped with Demo Post");
      await expect(page.getByText("Tracking will appear here once your order ships.")).toHaveCount(0);
      await expectNoAxeViolations(page);

      // The shipping email is in the development outbox, in the brand's name.
      const outbox = (await (await request.get(`${base}/api/dev/outbox`)).json()) as { messages: { to: string; subject: string }[] };
      expect(outbox.messages.some((m) => m.to === email && m.subject === `Your ${brand.name} order ${number} has shipped`)).toBe(true);
    });

    test("a cancel link that does not match an order says it no longer works", async ({ page }) => {
      await page.goto(`${base}/orders/cancel?order=${brand.prefix}-9999&token=not-a-real-token-0123456789`);
      await expect(page.getByRole("heading", { level: 1, name: "Cancel your order" })).toBeVisible();
      await page.getByRole("button", { name: "Cancel and refund my order" }).click();
      await expect(page.getByRole("alert")).toContainText("This link no longer works");
      await expectNoAxeViolations(page);
    });
  });
}
