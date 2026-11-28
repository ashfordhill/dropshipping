import Box from "@mui/material/Box";
import { useBrand } from "../../brand/BrandContext";
import { LAYOUT_PRESETS } from "../../brand/presets";
import { SectionView } from "../../brand/sections";
import { usePageTitle } from "../usePageTitle";

export function HomePage() {
  const brand = useBrand();
  const preset = LAYOUT_PRESETS[brand.layoutPreset];
  usePageTitle();
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: preset.sectionGap, pb: preset.sectionGap }}>
      {brand.home.map((section, index) => (
        <SectionView key={section.id ?? `${section.type}-${index}`} section={section} />
      ))}
    </Box>
  );
}
