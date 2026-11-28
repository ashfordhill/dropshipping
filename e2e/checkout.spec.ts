import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Browse, cart, fake checkout, order creation, success page, order lookup and the outbox, in both made-up
// demo brands (CP-01 to CP-04, OF-07, P-03, P-04). The server runs with PAYMENTS_MODE=fake.
const origin = (host: string) => `http://${host}:8787`;

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations).toEqual([]);
}
async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

const brands = [
  { name: "Sunny Demo Co.", host: "demo.localhost", prefix: "SUN", product: "Orbit spinner", slug: "orbit-spinner", cart: "Cart" },
  { name: "Slate Demo Studio", host: "demo-alt.localhost", prefix: "SLT", product: "Glow desk lamp", slug: "glow-desk-lamp", cart: "Cart" },
] as const;

for (const brand of brands) {
  test.describe(brand.name, () => {
    const base = origin(brand.host);

    test("browse, cart, fake checkout, success page and order lookup", async ({ page }, info) => {
      const email = `shopper-${info.project.name}-${brand.prefix.toLowerCase()}@example.test`;
      await page.goto(`${base}/products/${brand.slug}`);
      await expect(page.getByRole("heading", { level: 1, name: brand.product })).toBeVisible();
      await page.getByRole("button", { name: "Add to cart" }).click();
      await expect(page.getByText("Added to your cart.")).toBeVisible();
      await expect(page.getByRole("link", { name: "Cart, 1 item" })).toBeVisible();
      await page.getByRole("link", { name: "View cart" }).click();

      // Cart: prices come from the server.
      await expect(page).toHaveURL(/\/cart/);
      await expect(page.getByRole("heading", { level: 1, name: "Your cart" })).toBeVisible();
      const list = page.getByRole("list", { name: "Cart items" });
      await expect(list.getByRole("link", { name: brand.product })).toBeVisible();
      await page.getByRole("button", { name: `Increase quantity of ${brand.product}` }).click();
      await expect(page.getByRole("link", { name: "Cart, 2 items" })).toBeVisible();
      await expect(page.getByText("Total", { exact: true })).toBeVisible();
      await expectNoAxeViolations(page);
      await expectNoHorizontalScroll(page);

      // The cart survives a reload and belongs to this brand only.
      await page.reload();
      await expect(page.getByRole("link", { name: brand.product })).toBeVisible();

      await page.getByRole("button", { name: "Checkout" }).click();
      await expect(page).toHaveURL(/\/checkout\/fake\//);
      await expect(page.getByText(/Test checkout. No payment is taken/)).toBeVisible();
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Full name").fill("Sam Shopper");
      await page.getByLabel("Address").fill("1 Demo Way");
      await page.getByLabel("City").fill("Springfield");
      await page.getByLabel("State").fill("IL");
      await page.getByLabel("ZIP code").fill("62701");
      await expectNoAxeViolations(page);
      await expectNoHorizontalScroll(page);
      await page.getByRole("button", { name: /^Pay / }).click();

      // Success: the order exists, the cart is empty.
      await expect(page).toHaveURL(/\/checkout\/success/);
      await expect(page.getByRole("heading", { level: 1, name: "Thank you for your order" })).toBeVisible();
      const numberText = await page.getByText(new RegExp(`^Order number ${brand.prefix}-\\d+$`)).textContent();
      const number = numberText!.replace("Order number ", "");
      await expect(page.getByText(/s\*\*\*@example\.test/).or(page.getByText(/@example\.test/))).toBeVisible();
      await expect(page.getByRole("link", { name: "Cart", exact: true })).toBeVisible();
      await expectNoAxeViolations(page);

      // Lookup by order number and email.
      await page.getByRole("link", { name: "Check order status" }).click();
      await expect(page.getByLabel(/Order number/)).toHaveValue(number);
      await page.getByLabel("Email").fill(email);
      await page.getByRole("button", { name: "Look up order" }).click();
      await expect(page.getByRole("heading", { level: 2, name: `Order ${number}` })).toBeVisible();
      // Slice 5: the order workflow starts at once, so the order may already be "Being prepared".
      await expect(page.getByText(/^Status: (Order received|Being prepared)$/)).toBeVisible();
      await expect(page.getByText(`1 x ${brand.product}`).or(page.getByText(new RegExp(`^2 x ${brand.product}`)))).toBeVisible();
      await expect(page.getByText("Tracking will appear here once your order ships.")).toBeVisible();
      await expectNoAxeViolations(page);
      await expectNoHorizontalScroll(page);

      // The confirmation email is in the outbox, in this brand's name.
      await page.goto(`${base}/dev/outbox`);
      await expect(page.getByRole("heading", { level: 2, name: `Your ${brand.name} order ${number}` })).toBeVisible();
      await expectNoAxeViolations(page);
    });
  });
}

test("a wrong email does not reveal an order", async ({ page }) => {
  await page.goto(`${origin("demo.localhost")}/orders/lookup`);
  await page.getByLabel(/Order number/).fill("SUN-1001");
  await page.getByLabel("Email").fill("nobody@example.test");
  await page.getByRole("button", { name: "Look up order" }).click();
  await expect(page.getByRole("alert")).toContainText("could not find an order");
  await expectNoAxeViolations(page);
});

test("the cart is separate for each brand", async ({ page }) => {
  await page.goto(`${origin("demo.localhost")}/products/orbit-spinner`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("link", { name: "Cart, 1 item" })).toBeVisible();
  // Different host, different origin, and the cart store is keyed by brand besides.
  await page.goto(`${origin("demo-alt.localhost")}/cart`);
  await expect(page.getByText("Your cart is empty.")).toBeVisible();
});

test("an empty cart page passes axe", async ({ page }) => {
  await page.goto(`${origin("demo.localhost")}/cart`);
  await expect(page.getByText("Your cart is empty.")).toBeVisible();
  await expectNoAxeViolations(page);
});
