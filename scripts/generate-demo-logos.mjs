// Generates logo.svg and favicon.svg for each demo brand fixture from its brand.json.
// Run: node scripts/generate-demo-logos.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../fixtures/brands/", import.meta.url));

function escapeXml(value) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);
}

function mark(brand) {
  const { primary, secondary, surface } = brand.theme.palette;
  // The playful preset gets a sun-like burst; the clean preset gets a slate square.
  if (brand.layoutPreset === "playful") {
    return `<circle cx="24" cy="24" r="22" fill="${primary}"/><circle cx="24" cy="24" r="9" fill="${surface}"/><circle cx="24" cy="24" r="4" fill="${secondary}"/>`;
  }
  return `<rect x="2" y="2" width="44" height="44" rx="6" fill="${primary}"/><path d="M12 32 L24 14 L36 32 Z" fill="${surface}"/>`;
}

for (const slug of ["demo", "demo-alt"]) {
  const dir = `${root}${slug}/`;
  const brand = JSON.parse(readFileSync(`${dir}brand.json`, "utf8"));
  const { text, background } = brand.theme.palette;
  const name = escapeXml(brand.name);
  const logo =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 48" width="260" height="48" role="img" aria-label="${name}">` +
    `<g>${mark(brand)}</g>` +
    `<text x="58" y="31" font-family="${escapeXml(brand.theme.fonts.heading)}" font-size="22" font-weight="700" fill="${text}">${name}</text></svg>\n`;
  const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48"><rect width="48" height="48" fill="${background}"/>${mark(brand)}</svg>\n`;
  writeFileSync(`${dir}logo.svg`, logo);
  writeFileSync(`${dir}favicon.svg`, favicon);
}
