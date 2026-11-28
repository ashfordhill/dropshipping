import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// A host no brand claims gets the neutral theme (BT-05), and the shell mounts.
test("storefront mounts with the neutral theme and meets WCAG 2.2 AA", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Welcome" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-brand", "neutral");

  // P-04: storefront flows meet WCAG 2.2 AA, with a clean axe run.
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
});

test("the API still answers", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(await response.json()).toEqual({ ok: true });
});
