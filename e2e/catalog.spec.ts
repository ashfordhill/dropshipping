import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Browse, search and product pages in both made-up demo brands (CT-01, CT-04, CT-05, P-03, P-04).
// Each brand is reached by its own hostname; *.localhost resolves to this machine.
const origin = (host: string) => `http://${host}:8787`;

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("Sunny Demo Co.", () => {
  const base = origin("demo.localhost");

  test("browse: home, collection tile, product tile, product page", async ({ page }) => {
    await page.goto(`${base}/`);
    // Featured products on the home page come from the catalog.
    const featured = page.getByRole("region", { name: "Featured picks" });
    await expect(featured.getByRole("link", { name: /Orbit spinner/ })).toBeVisible();

    await page.getByRole("link", { name: /Desk toys/ }).first().click();
    await expect(page).toHaveURL(/\/collections\/desk-toys$/);
    await expect(page.getByRole("heading", { level: 1, name: "Desk toys" })).toBeVisible();
    await expect(page).toHaveTitle("Desk toys | Sunny Demo Co.");
    const tiles = page.getByRole("list", { name: "Desk toys products" });
    await expect(tiles.getByRole("link")).toHaveCount(3); // the retired first edition is not listed
    await expect(tiles.getByRole("link", { name: /Orbit spinner \(first edition\)/ })).toHaveCount(0);
    await expect(tiles.getByRole("link", { name: /Orbit spinner/ })).toContainText("From $14.99");
    // Tile images really loaded from R2.
    const firstImage = tiles.getByRole("img").first();
    await expect(firstImage).toBeVisible();
    await expect.poll(() => firstImage.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await expectNoAxeViolations(page);
    await expectNoHorizontalScroll(page);

    await tiles.getByRole("link", { name: /Orbit spinner/ }).click();
    await expect(page).toHaveURL(/\/products\/orbit-spinner$/);
    await expect(page.getByRole("heading", { level: 1, name: "Orbit spinner" })).toBeVisible();
    await expect(page).toHaveTitle("Orbit spinner | Sunny Demo Co.");
  });

  test("product page: variants change the price, delivery window, compliance badges and gallery", async ({ page }) => {
    await page.goto(`${base}/products/orbit-spinner`);
    await expect(page.getByRole("heading", { level: 1, name: "Orbit spinner" })).toBeVisible();
    await expect(page.getByText("$14.99", { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Copper" }).check();
    await expect(page.getByText("$16.99", { exact: true })).toBeVisible();

    await expect(page.getByRole("heading", { level: 2, name: "Delivery window" })).toBeVisible();
    await expect(page.getByText(/^Estimated delivery [A-Z][a-z]{2} \d{1,2} to [A-Z][a-z]{2} \d{1,2}$/)).toBeVisible();
    await expect(page.getByText(/usually 9 to 19 days from your order/)).toBeVisible();

    const facts = page.getByRole("list", { name: "Product facts" });
    await expect(facts.getByRole("listitem")).toHaveText(["Ages 14+", "No batteries", "Made in CN"]);

    const main = page.getByRole("img", { name: "Orbit spinner, front view" });
    await expect.poll(() => main.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await page.getByRole("button", { name: "Show image 2 of 2" }).click();
    await expect(page.getByRole("img", { name: "Orbit spinner, side view" }).first()).toBeVisible();

    await expect(page.getByRole("button", { name: "Add to cart" })).toBeEnabled();
    await expectNoAxeViolations(page);
    await expectNoHorizontalScroll(page);
  });

  test("a children's-style or compliance badge set is shown for regulated products", async ({ page }) => {
    await page.goto(`${base}/products/circuit-builder-kit`);
    const facts = page.getByRole("list", { name: "Product facts" });
    await expect(facts.getByRole("listitem")).toHaveText(["Ages 14+", "Batteries required, not included", "Small parts", "CPSC-regulated product", "Made in CN"]);
  });

  test("search: finds products, shows none for a miss, works from the header", async ({ page }) => {
    await page.goto(`${base}/`);
    const search = page.getByRole("banner").getByRole("search");
    await search.getByRole("searchbox").fill("microscope");
    await search.getByRole("searchbox").press("Enter");
    await expect(page).toHaveURL(/\/search\?q=microscope$/);
    await expect(page.getByRole("heading", { level: 1, name: "Search results for “microscope”" })).toBeVisible();
    const results = page.getByRole("list", { name: "Search results" });
    await expect(results.getByRole("link", { name: /Pocket microscope/ })).toBeVisible();
    await expect(page.getByText(/products? found/)).toBeVisible();
    await expectNoAxeViolations(page);

    await page.goto(`${base}/search?q=zzzzzz`);
    await expect(page.getByText('No products match "zzzzzz"', { exact: false })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("search never shows draft, retired or other brands' products", async ({ page }) => {
    await page.goto(`${base}/search?q=bubble`); // the draft children's kit
    await expect(page.getByText(/No products match/)).toBeVisible();
    await page.goto(`${base}/search?q=first%20edition`); // the retired product
    await expect(page.getByText(/No products match/)).toBeVisible();
    await page.goto(`${base}/search?q=pen%20stand`); // visible only in the other brand
    await expect(page.getByText(/No products match/)).toBeVisible();
  });

  test("404: unknown, hidden and draft pages return a real 404 with a helpful page", async ({ page }) => {
    for (const path of ["/products/nope", "/products/bubble-lab-junior", "/products/orbit-spinner-v1", "/products/cable-organizer-tray", "/collections/nope"]) {
      const response = await page.goto(`${base}${path}`);
      expect(response?.status(), path).toBe(404);
      await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
    }
    await page.goto(`${base}/products/nope`);
    await expect(page.getByRole("link", { name: "Search the shop" })).toBeVisible();
    await expectNoAxeViolations(page);
    // A client-side visit to a missing product shows the same page.
    await page.goto(`${base}/`);
    await page.evaluate(() => {
      history.pushState({}, "", "/products/nope");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  });

  test("raw HTML carries title, description, Open Graph, Twitter tags and Product JSON-LD", async ({ request }) => {
    const productHtml = await (await request.get(`${base}/products/glow-desk-lamp`)).text();
    expect(productHtml).toContain("<title>Glow desk lamp | Sunny Demo Co.</title>");
    expect(productHtml).toMatch(/<meta name="description" content="A slim rechargeable lamp/);
    expect(productHtml).toContain('<meta property="og:title" content="Glow desk lamp | Sunny Demo Co.">');
    expect(productHtml).toContain('<meta property="og:type" content="product">');
    expect(productHtml).toContain(`<meta property="og:image" content="${base}/api/media/products/glow-desk-lamp/glow-desk-lamp-1.png">`);
    expect(productHtml).toContain('<meta name="twitter:card" content="summary_large_image">');
    const match = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(productHtml);
    const data = JSON.parse(match![1]!);
    expect(data["@type"]).toBe("Product");
    expect(data.offers.map((o: { price: string }) => o.price)).toEqual(["39.99", "39.99"]);

    const collectionHtml = await (await request.get(`${base}/collections/light-and-glow`)).text();
    expect(collectionHtml).toContain("<title>Light and glow | Sunny Demo Co.</title>");
    expect(collectionHtml).toContain('<meta property="og:title" content="Light and glow | Sunny Demo Co.">');
    expect(collectionHtml).toContain('<meta name="twitter:title" content="Light and glow | Sunny Demo Co.">');
    expect(collectionHtml).toContain('"@type":"Product"');
    expect(collectionHtml).toContain('"@type":"CollectionPage"');
  });

  test("robots.txt and sitemap.xml", async ({ request }) => {
    const robots = await (await request.get(`${base}/robots.txt`)).text();
    expect(robots).toContain(`Sitemap: ${base}/sitemap.xml`);
    const sitemap = await (await request.get(`${base}/sitemap.xml`)).text();
    expect(sitemap).toContain(`<loc>${base}/products/orbit-spinner</loc>`);
    expect(sitemap).toContain(`<loc>${base}/collections/gift-bundles</loc>`);
    expect(sitemap).not.toContain("bubble-lab-junior");
    expect(sitemap).not.toContain("orbit-spinner-v1");
    expect(sitemap).not.toContain("cable-organizer-tray");
  });
});

test.describe("Slate Demo Studio", () => {
  const base = origin("demo-alt.localhost");

  test("shows its own catalog, in its own layout", async ({ page }) => {
    await page.goto(`${base}/collections/desk-accessories`);
    await expect(page.getByRole("heading", { level: 1, name: "Desk accessories" })).toBeVisible();
    await expect(page).toHaveTitle("Desk accessories | Slate Demo Studio");
    const tiles = page.getByRole("list", { name: "Desk accessories products" });
    await expect(tiles.getByRole("link", { name: /Cable organizer tray/ })).toBeVisible();
    await expect(tiles.getByRole("link", { name: /Walnut-look pen stand/ })).toBeVisible();
    await expectNoAxeViolations(page);
    await expectNoHorizontalScroll(page);

    await tiles.getByRole("link", { name: /Cable organizer tray/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Cable organizer tray" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Sand" })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test("does not show products that are visible only to the other brand", async ({ page }) => {
    for (const path of ["/products/circuit-builder-kit", "/products/magnetic-sculpture-set", "/products/desk-science-bundle"]) {
      const response = await page.goto(`${base}${path}`);
      expect(response?.status(), path).toBe(404);
    }
    await page.goto(`${base}/search?q=circuit`);
    await expect(page.getByText(/No products match/)).toBeVisible();
  });

  test("a shared product shows this brand's name in raw HTML", async ({ request }) => {
    const html = await (await request.get(`${base}/products/glow-desk-lamp`)).text();
    expect(html).toContain("<title>Glow desk lamp | Slate Demo Studio</title>");
    const sitemap = await (await request.get(`${base}/sitemap.xml`)).text();
    expect(sitemap).toContain(`<loc>${base}/products/walnut-pen-stand</loc>`);
    expect(sitemap).not.toContain("circuit-builder-kit");
  });
});
