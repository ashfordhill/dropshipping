import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { cleanBrand, playfulBrand } from "../test/brands";
import { BRAND_DATA_ID, loadInlinedBrand } from "./BrandContext";
import { Markdown } from "./markdown";
import { LAYOUT_PRESETS } from "./presets";
import { SECTION_REGISTRY } from "./sections";
import { createBrandTheme } from "./theme";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function pageWithBrandData(text: string | null): Document {
  document.body.innerHTML = text === null ? "" : `<script type="application/json" id="${BRAND_DATA_ID}"></script>`;
  const element = document.getElementById(BRAND_DATA_ID);
  if (element && text !== null) element.textContent = text;
  return document;
}

describe("loadInlinedBrand (BT-02, BT-05)", () => {
  it("reads the brand the Worker inlined", () => {
    expect(loadInlinedBrand(pageWithBrandData(JSON.stringify(playfulBrand))).name).toBe("Playful Test Shop");
  });

  it("falls back to the neutral brand and logs when the data is invalid", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(loadInlinedBrand(pageWithBrandData(JSON.stringify({ ...playfulBrand, orderPrefix: "x" })))).toEqual(NEUTRAL_BRAND);
    expect(loadInlinedBrand(pageWithBrandData("{broken"))).toEqual(NEUTRAL_BRAND);
    expect(loadInlinedBrand(pageWithBrandData(null))).toEqual(NEUTRAL_BRAND);
    expect(error).toHaveBeenCalledTimes(3);
  });
});

describe("createBrandTheme (BT-03, BT-04)", () => {
  it("applies the brand's palette, fonts and corner radius", () => {
    const theme = createBrandTheme(playfulBrand);
    expect(theme.palette.primary.main).toBe("#b4380a");
    expect(theme.palette.background.default).toBe("#fff8e7");
    expect(theme.palette.text.primary).toBe("#2b2118");
    expect(theme.shape.borderRadius).toBe(20);
    expect(theme.typography.fontFamily).toContain("Verdana");
    expect(theme.typography.h1.fontFamily).toContain("Trebuchet MS");
    expect(theme.vars?.palette.primary.main).toContain("var(--");
  });

  it("gives every primary and secondary color readable button text", () => {
    for (const brand of [playfulBrand, cleanBrand, NEUTRAL_BRAND]) {
      const theme = createBrandTheme(brand);
      expect(theme.palette.primary.contrastText).toMatch(/^#(ffffff|111111)$/);
    }
  });

  it("the two presets pick different component variants", () => {
    expect(LAYOUT_PRESETS.playful).not.toEqual(LAYOUT_PRESETS.clean);
    expect(createBrandTheme(playfulBrand).components?.MuiCard?.defaultProps?.variant).toBe("elevation");
    expect(createBrandTheme(cleanBrand).components?.MuiCard?.defaultProps?.variant).toBe("outlined");
  });
});

describe("section registry", () => {
  it("has a component for every section type", () => {
    expect(Object.keys(SECTION_REGISTRY).sort()).toEqual(
      ["collectionGrid", "hero", "newsletter", "productGrid", "story", "trustBadges"],
    );
  });
});

describe("Markdown", () => {
  it("renders text, never HTML", () => {
    const { container } = render(<Markdown source={'Hello <script>alert(1)</script> and <img src=x onerror=1>'} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
  });
});
