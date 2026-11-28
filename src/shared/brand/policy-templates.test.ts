import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RETENTION_DAYS } from "../privacy/retention";
import { parseBrandConfig, POLICY_SLUGS } from "./schema";
import { POLICY_TEMPLATES, renderPolicies } from "./policy-templates";

// Slice 11: the policy templates.

const profiles = JSON.parse(readFileSync("fixtures/products/shipping-profiles.json", "utf8"));
const values = { brandName: "Test Brand", supportEmail: "help@example.test", shippingProfiles: profiles };

describe("policy templates", () => {
  it("cover every policy page the brand model has", () => {
    expect(Object.keys(POLICY_TEMPLATES).sort()).toEqual([...POLICY_SLUGS].sort());
  });

  it("render with no placeholder left over, naming the brand and the support address", () => {
    const rendered = renderPolicies(values);
    for (const slug of POLICY_SLUGS) {
      expect(rendered[slug].markdown).not.toMatch(/\{\{|\}\}/);
      expect(rendered[slug].markdown.startsWith(`# ${rendered[slug].title}\n`)).toBe(true);
    }
    expect(rendered.terms.markdown).toContain("Test Brand");
    expect(rendered.contact.markdown).toContain("help@example.test");
  });

  it("show a delivery window for every shipping profile, from its handling plus transit days", () => {
    const text = renderPolicies(values).shipping.markdown;
    expect(text).toContain("- **Tracked, duties paid:** 9 to 19 days");
    expect(text).toContain("- **Express, duties paid:** 6 to 12 days");
  });

  it("state the same retention periods the cleanup job uses", () => {
    const text = renderPolicies(values).privacy.markdown;
    expect(text).toContain(`Contact messages: ${RETENTION_DAYS.contactMessage} days`);
    expect(text).toContain(`${RETENTION_DAYS.issueReport} days after we settle`);
    expect(text).toContain(`${RETENTION_DAYS.orderPersonalData} days after you order`);
  });

  it("say what is true of the store: US only, duties included, no trackers yet", () => {
    const rendered = renderPolicies(values);
    expect(rendered.terms.markdown).toContain("United States");
    expect(rendered.shipping.markdown).toContain("Import duties are included");
    expect(rendered.privacy.markdown).toContain("do not run advertising or analytics trackers");
  });

  it("refuse to render without shipping profiles, since the shipping page needs real windows", () => {
    expect(() => renderPolicies({ ...values, shippingProfiles: [] })).toThrow(/shipping profile/);
  });

  it.each(["demo", "demo-alt"])("are what the %s demo brand carries, so the fixture and the template stay in step", (slug) => {
    const brand = JSON.parse(readFileSync(`fixtures/brands/${slug}/brand.json`, "utf8"));
    const supportEmail = /([\w.-]+@[\w.-]+\.test)/.exec(brand.policies.contact.markdown)?.[1];
    expect(supportEmail).toBeTruthy();
    expect(brand.policies).toEqual(renderPolicies({ brandName: brand.name, supportEmail: supportEmail!, shippingProfiles: profiles }));
    expect(parseBrandConfig(brand).ok).toBe(true);
  });
});
