import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Slice 11: go-live readiness. Every storefront page and the back office run under the real content security
// policy with no violations; the policy pages meet WCAG 2.2 AA; the security headers are on the page response.

const BRANDS = [
  { slug: "demo", host: "demo.localhost", name: "Sunny Demo Co.", product: "orbit-spinner", collection: "desk-toys" },
  { slug: "demo-alt", host: "demo-alt.localhost", name: "Slate Demo Studio", product: "glow-desk-lamp", collection: "desk-accessories" },
];
const POLICIES = ["terms", "privacy", "shipping", "returns", "contact"];
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function watchViolations(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { __csp: string[] }).__csp.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /content security policy/i.test(message.text())) consoleErrors.push(message.text());
  });
  return async () => [...consoleErrors, ...(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp))];
}

for (const brand of BRANDS) {
  const base = `http://${brand.host}:8787`;

  test(`${brand.slug}: a page carries the content security policy and the security headers`, async ({ request }) => {
    const response = await request.get(`${base}/`);
    const csp = response.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com https://js.stripe.com");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    // The API gets the headers but no page policy.
    const api = await request.get(`${base}/api/health`);
    expect(api.headers()["x-content-type-options"]).toBe("nosniff");
  });

  test(`${brand.slug}: the storefront runs under the policy with no violation and no consent banner`, async ({ page }) => {
    const violations = await watchViolations(page);
    for (const path of ["/", `/collections/${brand.collection}`, `/products/${brand.product}`, "/search?q=lamp", "/orders/lookup", ...POLICIES.map((p) => `/policies/${p}`)]) {
      await page.goto(`${base}${path}`);
      await page.locator("h1").first().waitFor();
    }
    // Cart with an item in it.
    await page.goto(`${base}/products/${brand.product}`);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await page.getByText("Added to your cart.").waitFor();
    await page.goto(`${base}/cart`);
    await page.locator("h1").first().waitFor();
    // No tracker exists, so nothing asks for consent.
    await expect(page.getByRole("region", { name: "Privacy choices" })).toHaveCount(0);
    expect(await violations()).toEqual([]);
  });

  test(`${brand.slug}: the policy pages are the brand's own, and meet WCAG 2.2 AA`, async ({ page }) => {
    for (const policy of POLICIES) {
      await page.goto(`${base}/policies/${policy}`);
      await expect(page.locator("h1")).toBeVisible();
      if (policy === "terms" || policy === "privacy") await expect(page.locator("#main")).toContainText(brand.name);
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
      expect(results.violations, policy).toEqual([]);
    }
    await page.goto(`${base}/policies/shipping`);
    await expect(page.getByText("Tracked, duties paid:")).toBeVisible();
    await page.goto(`${base}/policies/privacy`);
    await expect(page.getByText(/Contact messages: 90 days/)).toBeVisible();
  });
}

test("the back office loads under the policy with no violation", async ({ page }) => {
  const violations = await watchViolations(page);
  await page.goto("http://demo.localhost:8787/admin/#/tasks");
  await page.getByRole("textbox", { name: "Order or task" }).waitFor();
  expect(await violations()).toEqual([]);
});
