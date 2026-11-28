// Draws the made-up product pictures in fixtures/products/images: flat-colored PNGs with
// simple shapes, built with node:zlib only. Output is deterministic.
//
//   node scripts/generate-demo-product-images.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const SIZE = 640;

function hash(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return [f(0), f(8), f(4)];
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function drawPng(slug, index) {
  const seed = hash(`${slug}:${index}`);
  const hue = hash(slug) % 360;
  const bg = hsl(hue, 0.55, 0.9);
  const dark = hsl((hue + 20) % 360, 0.6, 0.38);
  const light = hsl((hue + 180) % 360, 0.55, 0.7);
  const cx = SIZE * (0.4 + ((seed % 21) / 100));
  const cy = SIZE * (0.4 + (((seed >> 5) % 21) / 100));
  const radius = SIZE * (0.22 + (((seed >> 9) % 8) / 100));
  const rx = SIZE * (index % 2 === 0 ? 0.12 : 0.55);
  const ry = SIZE * (index % 2 === 0 ? 0.62 : 0.1);

  const raw = Buffer.alloc((SIZE * 3 + 1) * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const row = y * (SIZE * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < SIZE; x++) {
      let color = bg;
      if (x >= rx && x < rx + SIZE * 0.32 && y >= ry && y < ry + SIZE * 0.26) color = light;
      if ((x - cx) ** 2 + (y - cy) ** 2 < radius ** 2) color = dark;
      if ((x - cx) ** 2 + (y - cy) ** 2 < (radius * 0.45) ** 2) color = bg;
      raw.set(color, row + 1 + x * 3);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const products = JSON.parse(readFileSync("fixtures/products/products.json", "utf8"));
  mkdirSync("fixtures/products/images", { recursive: true });
  for (const product of products) {
    product.images.forEach((image, index) => {
      writeFileSync(`fixtures/products/images/${image.file}`, drawPng(product.slug, index));
    });
  }
  console.log(`wrote ${products.reduce((n, p) => n + p.images.length, 0)} images`);
}
