import { AssistedAdapter } from "./assisted";
import { BuckyDropAdapter } from "./buckydrop";
import { CjAdapter } from "./cj";
import { MockAdapter } from "./mock";
import type { VendorAdapter } from "./types";

// OF-03: one adapter is chosen per vendor offer, by the offer's `adapter` name. A new adapter is registered
// here; the workflow does not change.

export type AdapterFactory = (config: Record<string, unknown>, env: Env) => VendorAdapter;

export class AdapterRegistry {
  private readonly factories = new Map<string, AdapterFactory>();

  register(name: string, factory: AdapterFactory): this {
    this.factories.set(name, factory);
    return this;
  }

  has(name: string): boolean {
    return this.factories.has(name);
  }

  create(name: string, config: Record<string, unknown>, env: Env): VendorAdapter {
    const factory = this.factories.get(name);
    if (!factory) throw new UnknownAdapterError(name);
    return factory(config, env);
  }
}

export class UnknownAdapterError extends Error {
  constructor(readonly adapter: string) {
    super(`No vendor adapter is registered as "${adapter}"`);
  }
}

export function defaultRegistry(): AdapterRegistry {
  return new AdapterRegistry()
    .register("mock", (config) => MockAdapter.fromConfig(config))
    .register("assisted", (config) => AssistedAdapter.fromConfig(config))
    .register("cj", (config, env) => CjAdapter.fromConfig(config, env))
    .register("buckydrop", (config, env) => BuckyDropAdapter.fromConfig(config, env));
}
