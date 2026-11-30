import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { roomStorefront } from "../../templates/shoppable-rooms/vite.config.mjs";

const local = fileURLToPath(new URL("../ui-plan.local/shop-public/", import.meta.url));
export default roomStorefront(existsSync(local + "catalog.json") ? local : undefined);
