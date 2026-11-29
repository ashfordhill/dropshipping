import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const pathHere = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const catalogDirectory = existsSync(pathHere("../ui-plan.local/shop-public/catalog.json"))
  ? pathHere("../ui-plan.local/shop-public")
  : pathHere("./public");

export default defineConfig({
  root: pathHere("./"),
  publicDir: catalogDirectory,
  cacheDir: pathHere("../../node_modules/.vite/shop-preview"),
  plugins: [react()],
  build: {
    rollupOptions: { input: { shop: pathHere("index.html"), study: pathHere("study.html") } },
  },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    fs: { allow: [pathHere("./"), catalogDirectory, pathHere("../../node_modules")] },
  },
});
