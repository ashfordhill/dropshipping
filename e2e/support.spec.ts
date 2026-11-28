import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { buyAndShip, PNG_1X1 } from "./support/orders";

// AQ-02, Slice 10: a customer reports a problem with a photo from the status page; the operator reads it in
// the back office and refunds; the customer sees the refund. And the contact form. Demo brand, development bypass
// for the back office (the Access token check has its own tests).
const base = "http://demo.localhost:8787";
test.setTimeout(90_000);

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => ({ target: n.target, summary: n.any[0]?.message })) }))).toEqual([]);
}

test("an issue report with a photo leads to a refund the customer can see", async ({ page, request }, info) => {
  const tag = `${info.project.name}-${Date.now().toString(36)}`;
  const email = `issue-${tag}@example.test`;
  const ip = `10.4.${info.project.name === "mobile" ? 1 : 2}.${Math.floor(Math.random() * 200) + 1}`;
  const number = await buyAndShip(page, request, base, { email, ip });

  // The customer looks the order up and reports the problem.
  await page.goto(`${base}/orders/lookup?number=${number}`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Look up order" }).click();
  await expect(page.getByText("Status: Shipped")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Something wrong with this order?" })).toBeVisible();
  await page.getByRole("combobox", { name: /What went wrong/ }).click();
  await page.getByRole("option", { name: "It arrived damaged or broken" }).click();
  // Let the menu finish closing; axe would read its fade-out as low contrast.
  await expect(page.locator('li[data-value="wrong_item"]')).toHaveCount(0);
  await page.getByLabel(/Describe the problem/).fill("The spinner arrived with a cracked arm.");
  await page.getByLabel("Photo of the problem").setInputFiles({ name: "cracked-arm.png", mimeType: "image/png", buffer: PNG_1X1 });
  await expect(page.getByText("cracked-arm.png")).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("status")).toContainText("We have your report");

  // The acknowledgement is in the development outbox, in the brand's name.
  const outbox = (await (await request.get(`${base}/api/dev/outbox`)).json()) as { messages: { to: string; subject: string }[] };
  expect(outbox.messages.some((m) => m.to === email && m.subject === `We have your report about order ${number}`)).toBe(true);

  // The operator finds the task, sees the photo, and refunds.
  await page.goto(`${base}/admin/#/tasks`);
  await page.getByRole("textbox", { name: "Order or task" }).fill(number);
  await expect(page).toHaveURL(new RegExp(`q%22%3A%22${number}`));
  const row = page.getByRole("row", { name: /Customer reported a problem/ });
  await expect(row).toHaveCount(1);
  await row.click();
  await expect(page.getByText("The spinner arrived with a cracked arm.")).toBeVisible();
  const photo = page.getByRole("img", { name: "The customer's photo of the problem" });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1);
  await page.getByRole("button", { name: "Refund", exact: true }).click();
  await expect(page.getByText("Refunded. The customer has been emailed.")).toBeVisible();

  // The customer sees the refund on the status page; the order itself stays shipped.
  await page.goto(`${base}/orders/lookup?number=${number}`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Look up order" }).click();
  await expect(page.getByRole("list", { name: "Order history" })).toContainText(/Refunded \$/);
  await expect(page.getByRole("list", { name: "Order history" })).toContainText("You reported a problem");
  await expect(page.getByText("Status: Shipped")).toBeVisible();
  const mail = (await (await request.get(`${base}/api/dev/outbox`)).json()) as { messages: { to: string; subject: string }[] };
  expect(mail.messages.some((m) => m.to === email && m.subject.startsWith("Refund for"))).toBe(true);
});

test("the contact form sends a message the operator can read", async ({ page, request }, info) => {
  const tag = `${info.project.name}-${Date.now().toString(36)}`;
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `10.5.${info.project.name === "mobile" ? 1 : 2}.${Math.floor(Math.random() * 200) + 1}` });
  await page.goto(`${base}/policies/contact`);
  await expect(page.getByRole("heading", { level: 1, name: "Contact" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Send us a message" })).toBeVisible();
  await expectNoAxeViolations(page);

  // Nothing filled in: the form says what is missing and sends nothing.
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Enter your name")).toBeVisible();

  await page.getByLabel("Your name").fill("Sam Shopper");
  await page.getByLabel("Email").fill(`contact-${tag}@example.test`);
  await page.getByRole("textbox", { name: "Message" }).fill(`Where can I find the care instructions? (${tag})`);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("status")).toContainText("We have your message");

  const mail = (await (await request.get(`${base}/api/dev/outbox`)).json()) as { messages: { to: string; subject: string; text: string }[] };
  expect(mail.messages.some((m) => m.to === "operator@example.test" && m.text.includes(tag))).toBe(true);
  const list = (await (await request.get(`${base}/api/admin/messages?filter=${encodeURIComponent(JSON.stringify({ q: tag }))}`)).json()) as { total: number };
  expect(list.total).toBe(1);
});
