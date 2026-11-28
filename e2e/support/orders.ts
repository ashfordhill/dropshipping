import { deflateSync } from "node:zlib";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

// Shared by the after-purchase support tests and their evidence capture: buy the demo product through fake
// checkout and let the made-up vendor ship it, so the status page shows "Shipped".

export const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");

export async function buyAndShip(page: Page, request: APIRequestContext, base: string, options: { email: string; ip: string; slug?: string; prefix?: string }) {
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": options.ip });
  await page.goto(`${base}/products/${options.slug ?? "orbit-spinner"}`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("link", { name: "View cart" }).click();
  await page.getByRole("button", { name: "Checkout" }).click();
  await page.getByLabel("Email").fill(options.email);
  await page.getByLabel("Full name").fill("Sam Shopper");
  await page.getByLabel("Address").fill("1 Demo Way");
  await page.getByLabel("City").fill("Springfield");
  await page.getByLabel("State").fill("IL");
  await page.getByLabel("ZIP code").fill("62701");
  await page.getByRole("button", { name: /^Pay / }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Thank you for your order" })).toBeVisible();
  const number = (await page.getByText(new RegExp(`^Order number ${options.prefix ?? "SUN"}-\\d+$`)).textContent())!.replace("Order number ", "");
  // The workflow places the order with the made-up vendor and waits for it. Play the vendor.
  await expect
    .poll(async () => (await request.post(`${base}/api/dev/orders/${number}/vendor-events`, { data: { stage: "shipped" } })).status())
    .toBe(200);
  await expect
    .poll(
      async () => {
        const response = await request.post(`${base}/api/orders/lookup`, { data: { orderNumber: number, email: options.email }, headers: { "cf-connecting-ip": options.ip } });
        return ((await response.json()) as { status?: string }).status;
      },
      { timeout: 60_000 },
    )
    .toBe("shipped");
  return number;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** A small made-up picture (a grey desk with a dark crack across it) as a real PNG, for the evidence screenshots. */
export function demoPhotoPng(width = 320, height = 200): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      const crack = Math.abs(y - (40 + x * 0.45 + 10 * Math.sin(x / 11))) < 2.2;
      const shade = crack ? 25 : 190 - Math.round((y / height) * 50);
      row[1 + x * 3] = shade;
      row[2 + x * 3] = shade;
      row[3 + x * 3] = crack ? 25 : shade + 8;
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}
