import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { publishPack } from "./publish-pack.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const dependencies = resolve(dirname(createRequire(import.meta.url).resolve("vite/package.json")), "..");

export function roomStorefront(defaultPack = resolve(here, "example")) {
  const pack = process.env.SHOP_PACK_DIR ? resolve(process.env.SHOP_PACK_DIR) : defaultPack;
  const manifest = resolve(pack, "room-views.json");
  const initialBrand = (existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).brand) ||
    { id: "sunny", name: "Sunny", suffix: "Demo Co." };
  const pageTitle = [initialBrand.name, initialBrand.suffix].filter(Boolean).join(" ")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") + " · Rooms";
  return defineConfig(({ command }) => ({
    root: here,
    publicDir: command === "serve" ? pack : false,
    cacheDir: resolve(here, "node_modules/.vite"),
    define: { __INITIAL_ROOM_BRAND__: JSON.stringify(initialBrand) },
    plugins: [
      react(),
      {
        name: "shoppable-room-title",
        transformIndexHtml(html) {
          return html.replace("<title>Shoppable rooms</title>", () => "<title>" + pageTitle + "</title>");
        },
      },
      {
        name: "publish-shoppable-room-pack",
        apply: "build",
        async writeBundle(output) { await publishPack(pack, output.dir); },
      },
    ],
    build: {
      outDir: resolve(here, "dist"),
      rollupOptions: { input: { shop: resolve(here, "index.html"), study: resolve(here, "study.html") } },
    },
    server: { host: "127.0.0.1", port: 5174, strictPort: true, fs: { allow: [here, pack, dependencies] } },
  }));
}

export default roomStorefront();
