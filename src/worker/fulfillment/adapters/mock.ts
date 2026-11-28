import { vendorScriptSchema, type VendorScript } from "../../../shared/orders/scenario.ts";
import { scenarioByName } from "../scenarios";
import type { PlaceOrderRequest, PlaceOrderResult, VendorAdapter, VendorStatusUpdate } from "./types";

/**
 * OF-03, OF-08: replays a scripted vendor. It does what the YAML scenario says and nothing else, and it
 * never calls out of the Worker. The offer's adapter config names the scenario and which vendor in it
 * this offer is: `{"scenario":"out-of-stock","role":"fallback"}`. The role defaults to the primary vendor.
 * `{"script":{...}}` gives the script directly.
 */
export class MockAdapter implements VendorAdapter {
  readonly kind = "mock" as const;
  constructor(private readonly script: VendorScript) {}

  static fromConfig(config: Record<string, unknown>): MockAdapter {
    // A script given in the config itself wins; the simulator uses this for scenarios it holds in memory.
    if (config.script !== undefined) return new MockAdapter(vendorScriptSchema.parse(config.script));
    const name = typeof config.scenario === "string" ? config.scenario : "happy-path";
    const scenario = scenarioByName(name);
    if (!scenario) throw new Error(`Unknown mock scenario: ${name}`);
    const script = config.role === "fallback" ? scenario.vendors.fallback : scenario.vendors.primary;
    if (!script) throw new Error(`Scenario ${name} has no ${String(config.role)} vendor`);
    return new MockAdapter(script);
  }

  placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    const results = this.script.place;
    const scripted = results[Math.min(req.attempt, results.length) - 1]!;
    if (scripted.status === "placed") {
      return Promise.resolve({ status: "placed", vendorOrderRef: `MOCK-${req.orderNumber}-${req.item.sku}`, costCents: scripted.costCents, currency: req.offer.currency });
    }
    if (scripted.status === "rejected") {
      return Promise.resolve({ status: "rejected", reason: scripted.reason, ...(scripted.detail ? { detail: scripted.detail } : {}) });
    }
    return Promise.resolve({
      status: "needs_operator",
      task: { kind: "vendor_needs_operator", title: scripted.title, detail: scripted.detail ? { detail: scripted.detail } : {} },
    });
  }

  getStatus(): Promise<VendorStatusUpdate> {
    return Promise.resolve({ status: "unknown" });
  }
}
