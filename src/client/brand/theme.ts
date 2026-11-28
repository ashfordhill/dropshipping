import { createTheme } from "@mui/material/styles";
import { readableOn } from "../../shared/brand/color.ts";
import type { BrandConfig } from "../../shared/brand/schema.ts";
import { LAYOUT_PRESETS } from "./presets";

// BT-03 / BT-04: one MUI theme per brand, with CSS variables.
export function createBrandTheme(brand: BrandConfig) {
  const preset = LAYOUT_PRESETS[brand.layoutPreset];
  const { palette, fonts, cornerRadius } = brand.theme;
  const heading = { fontFamily: fonts.heading, fontWeight: preset.headingWeight };

  return createTheme({
    cssVariables: true,
    palette: {
      mode: "light",
      primary: { main: palette.primary, contrastText: readableOn(palette.primary) },
      secondary: { main: palette.secondary, contrastText: readableOn(palette.secondary) },
      background: { default: palette.background, paper: palette.surface },
      text: { primary: palette.text, secondary: palette.secondary },
    },
    shape: { borderRadius: cornerRadius },
    typography: {
      fontFamily: fonts.body,
      h1: { ...heading, fontSize: "2.25rem", lineHeight: 1.15 },
      h2: { ...heading, fontSize: "1.75rem", lineHeight: 1.2 },
      h3: { ...heading, fontSize: "1.25rem", lineHeight: 1.3 },
      h4: heading,
      h5: heading,
      h6: heading,
      button: { textTransform: "none", fontWeight: 600 },
    },
    components: {
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiCard: { defaultProps: { variant: preset.cardVariant } },
    },
  });
}
