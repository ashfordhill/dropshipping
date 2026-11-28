import { createContext, useContext, type ReactNode } from "react";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { parseBrandConfig, type BrandConfig } from "../../shared/brand/schema.ts";

export const BRAND_DATA_ID = "brand-data";

/** Reads the brand the Worker inlined into the page. Falls back to the neutral brand (BT-05). */
export function loadInlinedBrand(doc: Document = document): BrandConfig {
  const element = doc.getElementById(BRAND_DATA_ID);
  if (!element?.textContent) {
    console.error("No brand data in the page; using the neutral theme");
    return NEUTRAL_BRAND;
  }
  try {
    const parsed = parseBrandConfig(JSON.parse(element.textContent));
    if (parsed.ok) return parsed.brand;
    console.error("Inlined brand data failed validation; using the neutral theme", parsed.issues);
  } catch (error) {
    console.error("Inlined brand data is not valid JSON; using the neutral theme", error);
  }
  return NEUTRAL_BRAND;
}

const BrandContext = createContext<BrandConfig>(NEUTRAL_BRAND);

export function BrandProvider({ brand, children }: { brand: BrandConfig; children: ReactNode }) {
  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}

export function useBrand(): BrandConfig {
  return useContext(BrandContext);
}
