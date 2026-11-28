// CT-03: every product carries compliance data, and `canPublish` is the one gate that
// decides whether a product may go live. Fields are nullable so a draft can be saved
// half-filled; a null or blank value counts as missing.

export const BATTERY_VALUES = ["none", "included", "required"] as const;
export type BatteryValue = (typeof BATTERY_VALUES)[number];

export interface ComplianceInput {
  /** Youngest recommended age in years (0 = all ages). */
  ageGradeMin?: number | null;
  batteries?: BatteryValue | null;
  magnets?: boolean | null;
  smallParts?: boolean | null;
  /** Seeds, soil or plant material. */
  containsPlantMaterial?: boolean | null;
  cpscRegulated?: boolean | null;
  /** Reference to the Children's Product Certificate on file. */
  cpcFile?: string | null;
  hsCode?: string | null;
  /** ISO 3166-1 alpha-2. */
  countryOfOrigin?: string | null;
}

export type PublishBlockerCode = "missing_field" | "invalid_field" | "cpc_required" | "plant_material";

export interface PublishBlocker {
  code: PublishBlockerCode;
  field: keyof ComplianceInput;
  message: string;
}

export type PublishDecision = { ok: true } | { ok: false; blockers: PublishBlocker[] };

/** Products for this age and under are children's products and need a CPC on file. */
export const CHILDREN_MAX_AGE = 12;

const REQUIRED_FIELDS: (keyof ComplianceInput)[] = [
  "ageGradeMin",
  "batteries",
  "magnets",
  "smallParts",
  "containsPlantMaterial",
  "cpscRegulated",
  "hsCode",
  "countryOfOrigin",
];

const LABELS: Record<keyof ComplianceInput, string> = {
  ageGradeMin: "Age grade",
  batteries: "Batteries",
  magnets: "Magnets",
  smallParts: "Small parts",
  containsPlantMaterial: "Plant, seed or soil content",
  cpscRegulated: "CPSC-regulated flag",
  cpcFile: "CPC file",
  hsCode: "HS code",
  countryOfOrigin: "Country of origin",
};

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
}

export function isValidHsCode(value: string): boolean {
  return /^\d{4}([. ]?\d{2}){1,3}$/.test(value.trim());
}

export function canPublish(input: ComplianceInput): PublishDecision {
  const blockers: PublishBlocker[] = [];

  for (const field of REQUIRED_FIELDS) {
    if (isBlank(input[field])) {
      blockers.push({ code: "missing_field", field, message: `${LABELS[field]} is required before publishing.` });
    }
  }

  const invalid = (field: keyof ComplianceInput, why: string) =>
    blockers.push({ code: "invalid_field", field, message: `${LABELS[field]} ${why}.` });
  const { ageGradeMin, batteries, hsCode, countryOfOrigin } = input;
  if (!isBlank(ageGradeMin) && !(Number.isInteger(ageGradeMin) && (ageGradeMin as number) >= 0 && (ageGradeMin as number) <= 21)) {
    invalid("ageGradeMin", "must be a whole number of years from 0 to 21");
  }
  if (!isBlank(batteries) && !(BATTERY_VALUES as readonly string[]).includes(batteries as string)) {
    invalid("batteries", "must be none, included or required");
  }
  if (!isBlank(hsCode) && !isValidHsCode(hsCode as string)) invalid("hsCode", "must be 6 to 10 digits");
  if (!isBlank(countryOfOrigin) && !/^[A-Z]{2}$/.test(countryOfOrigin as string)) {
    invalid("countryOfOrigin", "must be a two-letter country code in capitals");
  }

  // Seeds, soil and plant material can never be published, whatever else is filled in.
  if (input.containsPlantMaterial === true) {
    blockers.push({
      code: "plant_material",
      field: "containsPlantMaterial",
      message: "Products containing seeds, soil or plant material can never be published.",
    });
  }

  // Ages 12 and under need a Children's Product Certificate on file.
  if (typeof ageGradeMin === "number" && Number.isInteger(ageGradeMin) && ageGradeMin >= 0 && ageGradeMin <= CHILDREN_MAX_AGE && isBlank(input.cpcFile)) {
    blockers.push({
      code: "cpc_required",
      field: "cpcFile",
      message: `Products for ages ${CHILDREN_MAX_AGE} and under need a CPC on file before publishing.`,
    });
  }

  return blockers.length === 0 ? { ok: true } : { ok: false, blockers };
}

export interface ComplianceBadge {
  id: string;
  label: string;
}

/** The short facts a shopper sees on a product page. Internal data (CPC file, HS code) stays out. */
export function complianceBadges(input: ComplianceInput): ComplianceBadge[] {
  const badges: ComplianceBadge[] = [];
  if (typeof input.ageGradeMin === "number") {
    badges.push({ id: "age", label: input.ageGradeMin > 0 ? `Ages ${input.ageGradeMin}+` : "All ages" });
  }
  if (input.batteries === "none") badges.push({ id: "batteries", label: "No batteries" });
  if (input.batteries === "included") badges.push({ id: "batteries", label: "Batteries included" });
  if (input.batteries === "required") badges.push({ id: "batteries", label: "Batteries required, not included" });
  if (input.magnets === true) badges.push({ id: "magnets", label: "Contains magnets" });
  if (input.smallParts === true) badges.push({ id: "small-parts", label: "Small parts" });
  if (input.cpscRegulated === true) badges.push({ id: "cpsc", label: "CPSC-regulated product" });
  if (input.countryOfOrigin) badges.push({ id: "origin", label: `Made in ${input.countryOfOrigin}` });
  return badges;
}
