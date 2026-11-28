import type { LayoutPresetName } from "../../shared/brand/schema.ts";

// BT-03: generically named layout presets pick component variants. A brand chooses
// one by name; it never carries component code.
export interface LayoutPreset {
  headerAlign: "start" | "center";
  heroAlign: "start" | "center";
  heroBand: "tinted" | "plain";
  sectionGap: number;
  tileColumns: { xs: number; md: number };
  cardVariant: "outlined" | "elevation";
  headingWeight: number;
}

export const LAYOUT_PRESETS: Record<LayoutPresetName, LayoutPreset> = {
  playful: {
    headerAlign: "center",
    heroAlign: "center",
    heroBand: "tinted",
    sectionGap: 7,
    tileColumns: { xs: 2, md: 4 },
    cardVariant: "elevation",
    headingWeight: 800,
  },
  clean: {
    headerAlign: "start",
    heroAlign: "start",
    heroBand: "plain",
    sectionGap: 6,
    tileColumns: { xs: 1, md: 3 },
    cardVariant: "outlined",
    headingWeight: 600,
  },
};
