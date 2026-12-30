/** Natural-language hospital setup parser and 1-click spin-up presets (CP-2b.1). */
import type { ControlPlaneIntakeFormValues } from "@medbrains/schemas";

export interface HospitalPreset {
  id: string;
  label: string;
  values: Partial<ControlPlaneIntakeFormValues>;
}

type Sub = ControlPlaneIntakeFormValues["substrate"];
type PresetSpec = readonly [string, string, string, number, number, number, number, Sub, number];

const PRESET_SPECS: readonly PresetSpec[] = [
  ["clinic", "Outpatient clinic", "Neighborhood Clinic", 0, 0, 0, 15, "cloud_azure", 2],
  ["multi", "100-bed hospital", "City Hospital", 100, 12, 3, 160, "bare_metal", 6],
  [
    "sovereign",
    "Sovereign air-gap",
    "Sovereign Hospital",
    150,
    20,
    4,
    240,
    "sovereign_air_gap",
    12,
  ],
];

/** One-click hospital templates for friction-free Control Plane spin-up. */
export const HOSPITAL_PRESETS: readonly HospitalPreset[] = PRESET_SPECS.map(
  ([id, label, name, beds, icu, ots, seats, substrate, scanners]) => ({
    id,
    label,
    values: {
      facility_name: name,
      campuses: 1,
      total_beds: beds,
      icu_beds: icu,
      ot_rooms: ots,
      clinical_seats: seats,
      substrate,
      handheld_scanners: scanners,
      has_inhouse_pharmacy: true,
      has_inhouse_lab: true,
      has_radiology_pacs: beds > 0,
      has_24x7_emergency: beds > 0,
      operates_blood_bank: false,
      dispenses_controlled_drugs: beds > 0,
      seeks_hospital_accreditation: beds > 0,
    },
  }),
);

const SUBSTRATES: ReadonlyArray<
  readonly [RegExp, ControlPlaneIntakeFormValues["substrate"], string]
> = [
  [/air[\s-]?gap|sovereign|offline/, "sovereign_air_gap", "Sovereign air-gap"],
  [/bare[\s-]?metal|dedicated\s+server/, "bare_metal", "Bare-metal server"],
  [/\bazure\b/, "cloud_azure", "Azure managed silo"],
  [/\baws\b|amazon/, "cloud_aws", "AWS managed silo"],
  [/\bgcp\b|google\s+cloud/, "cloud_gcp", "GCP managed silo"],
  [/on[\s-]?prem|proxmox|vmware/, "on_prem_vm", "On-premise VM"],
];

const FLAGS: ReadonlyArray<readonly [RegExp, keyof ControlPlaneIntakeFormValues]> = [
  [/\bpharmacy\b/, "has_inhouse_pharmacy"],
  [/\b(?:lab|laboratory|pathology)\b/, "has_inhouse_lab"],
  [/\b(?:pacs|radiology|ct|mri|dicom)\b/, "has_radiology_pacs"],
  [/\bblood\s*bank\b/, "operates_blood_bank"],
  [/\b(?:emergency|er|trauma|24\s*x\s*7)\b/, "has_24x7_emergency"],
  [/\b(?:nabh|jci|accredit\w*)\b/, "seeks_hospital_accreditation"],
  [/\b(?:narcotic\w*|ndps|controlled\s+drugs?)\b/, "dispenses_controlled_drugs"],
];

/** Extracts an integer directly preceding one of the given unit keywords. */
function countOf(text: string, re: RegExp): number | undefined {
  const m = re.exec(text);
  return m?.[1] ? Number.parseInt(m[1], 10) : undefined;
}

const CLINIC_RESET: Partial<ControlPlaneIntakeFormValues> = {
  total_beds: 0,
  icu_beds: 0,
  ot_rooms: 0,
  clinical_seats: 20,
  has_radiology_pacs: false,
  has_24x7_emergency: false,
  dispenses_controlled_drugs: false,
  seeks_hospital_accreditation: false,
};

/** Parses a plain-English hospital description into structured intake fields and reasons. */
export function parseHospitalPrompt(prompt: string): {
  values: Partial<ControlPlaneIntakeFormValues>;
  reasons: string[];
} {
  const lower = prompt.toLowerCase();
  const values: Partial<ControlPlaneIntakeFormValues> = {};
  const reasons: string[] = [];

  const beds = countOf(lower, /\b(\d{1,5})[\s-]{0,3}beds?\b/);
  if (beds !== undefined) {
    values.total_beds = Math.min(10_000, beds);
    values.clinical_seats = Math.max(10, Math.round(beds * 1.6));
    reasons.push(`${values.total_beds} beds`);
  } else if (/\b(?:clinic|outpatient|opd\s+only)\b/.test(lower)) {
    Object.assign(values, CLINIC_RESET);
    reasons.push("Outpatient clinic");
  }
  const icu = countOf(lower, /\b(\d{1,4})[\s-]{0,3}icu\b/);
  if (icu !== undefined) {
    values.icu_beds = Math.min(values.total_beds ?? 10_000, icu);
    reasons.push(`${values.icu_beds} ICU`);
  }
  const ots = countOf(lower, /\b(\d{1,3})[\s-]{0,3}(?:ots?\b|operating\s+theat)/);
  if (ots !== undefined) {
    values.ot_rooms = Math.min(500, ots);
    reasons.push(`${values.ot_rooms} OTs`);
  }
  const campuses = countOf(lower, /\b(\d{1,3})[\s-]{0,3}(?:campus|campuses|branches|sites)\b/);
  if (campuses !== undefined && campuses >= 1) {
    values.campuses = Math.min(250, campuses);
    reasons.push(`${values.campuses} campus(es)`);
  }
  const sub = SUBSTRATES.find(([re]) => re.test(lower));
  if (sub) {
    values.substrate = sub[1];
    reasons.push(sub[2]);
  }
  for (const [re, key] of FLAGS) {
    if (re.test(lower)) Object.assign(values, { [key]: true });
  }
  if (reasons.length === 0) reasons.push("Default hospital baseline");
  return { values, reasons };
}
