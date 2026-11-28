import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// The same pages in both made-up demo brands. *.localhost resolves to this machine, so
// each brand is reached by its own hostname (BT-02).
const BRANDS = [
  { slug: "demo", host: "demo.localhost", name: "Sunny Demo Co.", headline: "Little gadgets, big curiosity", background: "rgb(255, 248, 231)" },
  { slug: "demo-alt", host: "demo-alt.localhost", name: "Slate Demo Studio", headline: "Calm tools for focused work", background: "rgb(255, 255, 255)" },
];

const origin = (host: string) => `http://${host}:8787`;

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

for (const brand of BRANDS) {
  test.describe(brand.name, () => {
    test("home page: header, sections, footer, brand title and favicon", async ({ page }) => {
      await page.goto(`${origin(brand.host)}/`);
      await expect(page.getByRole("heading", { level: 1, name: brand.headline })).toBeVisible();
      await expect(page).toHaveTitle(new RegExp(`^${brand.name}`));
      await expect(page.locator("html")).toHaveAttribute("data-brand", brand.slug);
      await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", `/api/media/brands/${brand.slug}/favicon.svg`);
      await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", brand.name);

      const header = page.getByRole("banner");
      const logo = header.getByRole("img", { name: brand.name });
      await expect(logo).toBeVisible();
      // The logo really loaded from R2.
      expect(await logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
      await expect(header.getByRole("search")).toBeVisible();
      await expect(header.getByRole("link", { name: "Cart" })).toBeVisible();
      await expect(page.getByRole("contentinfo").getByRole("link", { name: "Returns" })).toBeVisible();

      await expectNoAxeViolations(page);
    });

    test("policy pages open from the footer and meet WCAG 2.2 AA", async ({ page }) => {
      await page.goto(`${origin(brand.host)}/`);
      await page.getByRole("contentinfo").getByRole("link", { name: "Returns" }).click();
      await expect(page).toHaveURL(/\/policies\/returns$/);
      await expect(page.getByRole("heading", { level: 1, name: "Returns" })).toBeVisible();
      await expect(page).toHaveTitle(`Returns | ${brand.name}`);
      await expectNoAxeViolations(page);

      // A direct visit (full reload) keeps the brand.
      await page.goto(`${origin(brand.host)}/policies/privacy`);
      await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-brand", brand.slug);
    });

    test("the page never shows the wrong theme: first paint is branded before any script runs", async ({ page }) => {
      await page.route("**/assets/*.js", (route) => route.abort());
      await page.goto(`${origin(brand.host)}/policies/terms`);
      await expect(page.locator("#root")).toBeEmpty();
      expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(brand.background);
      await expect(page.locator("html")).toHaveAttribute("data-brand", brand.slug);
    });

    test("header search and cart links work", async ({ page }) => {
      await page.goto(`${origin(brand.host)}/`);
      await page.getByRole("banner").getByRole("searchbox", { name: "Search the store" }).fill("lamp");
      await page.getByRole("banner").getByRole("button", { name: "Search" }).click();
      await expect(page).toHaveURL(/\/search\?q=lamp$/);
      await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeVisible();
      await page.getByRole("banner").getByRole("link", { name: "Cart" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Your cart" })).toBeVisible();
    });
  });
}

test("the two brands differ on the same path", async ({ request }) => {
  const [a, b] = await Promise.all(BRANDS.map((brand) => request.get(`${origin(brand.host)}/policies/shipping`).then((r) => r.text())));
  expect(a).toContain("Sunny Demo Co.");
  expect(a).not.toContain("Slate Demo Studio");
  expect(b).toContain("Slate Demo Studio");
  expect(b).not.toContain("Sunny Demo Co.");
});

test("?brand= switches brand outside production", async ({ page }) => {
  await page.goto("/?brand=demo-alt");
  await expect(page.getByRole("heading", { level: 1, name: "Calm tools for focused work" })).toBeVisible();
  await page.goto("/?brand=not-a-brand");
  await expect(page.locator("html")).toHaveAttribute("data-brand", "neutral");
});
