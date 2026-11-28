import { useEffect } from "react";
import { useBrand } from "../brand/BrandContext";

/** Sets the tab title to "<page> | <brand>"; the home page keeps the brand's own title. */
export function usePageTitle(page?: string) {
  const brand = useBrand();
  useEffect(() => {
    document.title = page ? `${page} | ${brand.name}` : brand.seo.title;
  }, [page, brand]);
}
