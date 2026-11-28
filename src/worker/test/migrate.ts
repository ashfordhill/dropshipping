import { env } from "cloudflare:workers";
import baseline from "../../../migrations/0000_baseline.sql?raw";
import brands from "../../../migrations/0001_brands.sql?raw";
import catalog from "../../../migrations/0002_catalog.sql?raw";
import orders from "../../../migrations/0003_orders.sql?raw";
import orderCore from "../../../migrations/0004_order_core.sql?raw";
import adminTasks from "../../../migrations/0005_admin_tasks.sql?raw";
import sourcing from "../../../migrations/0006_sourcing.sql?raw";
import vendorApis from "../../../migrations/0007_vendor_apis.sql?raw";
import support from "../../../migrations/0008_support.sql?raw";

/** Applies every migration to the test database, the way `wrangler d1 migrations apply` does. */
export async function applyMigrations(): Promise<void> {
  for (const migration of [baseline, brands, catalog, orders, orderCore, adminTasks, sourcing, vendorApis, support]) {
    for (const statement of migration.split("--> statement-breakpoint")) {
      const sql = statement.trim();
      if (sql) await env.DB.prepare(sql).run();
    }
  }
}
