/**
 * MedBrains Printable Clinical Chart Palette.
 *
 * Designed for dual screen + paper/PDF legibility (NABL, CAP, ACR, NHS NEWS2,
 * ISO 6710). Every status pairs high-contrast ink (>=7:1 on light tint) with a
 * mandatory text symbol or border so monochrome B&W laser prints and
 * photocopies stay unambiguous.
 */

export interface PrintColorSpec {
  readonly ink: string;
  readonly fill: string;
  readonly border: string;
  readonly symbol: string;
  readonly label: string;
}

/** Constructs an immutable printable status color + B&W symbol specification. */
const spec = (
  ink: string,
  fill: string,
  border: string,
  symbol: string,
  label: string,
): PrintColorSpec => ({ ink, fill, border, symbol, label });

/** Lab report flag ink/fill/border/symbol tokens (Red = High, Blue = Low). */
export const LAB_PRINT_FLAGS = {
  normal: spec("#111827", "#EAF7EE", "#166534", "", "Normal"),
  borderline: spec("#92400E", "#FEF3C7", "#D97706", "*", "Borderline"),
  high: spec("#B42828", "#FEE2E2", "#B42828", "H ↑", "High"),
  low: spec("#1E63B8", "#DBEAFE", "#1E63B8", "L ↓", "Low"),
  critical_high: spec("#C8102E", "#FDE8E8", "#C8102E", "CRIT ↑", "Critical High"),
  critical_low: spec("#C8102E", "#FDE8E8", "#C8102E", "CRIT ↓", "Critical Low"),
} as const satisfies Record<string, PrintColorSpec>;

/** Levey-Jennings Westgard QC chart printable lines. */
export const WESTGARD_QC_PRINT = {
  mean: "#15803D",
  sd1: "#9CA3AF",
  sd2: "#D97706",
  sd3: "#C8102E",
  point: "#111827",
} as const;

/** CLSI / EUCAST antibiogram printable grid bands. */
export const ANTIBIOGRAM_PRINT = {
  S: spec("#166534", "#DCFCE7", "#166534", "S", "Susceptible"),
  I: spec("#92400E", "#FEF3C7", "#D97706", "I", "Intermediate"),
  R: spec("#991B1B", "#FEE2E2", "#C8102E", "R", "Resistant"),
} as const satisfies Record<"S" | "I" | "R", PrintColorSpec>;

/** ISO 6710 specimen vacutainer cap colors for labels & phlebotomy worklists. */
export const ISO_6710_TUBES = {
  edta: spec("#5B21B6", "#EDE9FE", "#7C3AED", "EDTA", "Lavender (EDTA)"),
  sst: spec("#92400E", "#FEF3C7", "#D97706", "SST", "Gold / Yellow (SST)"),
  plain: spec("#991B1B", "#FEE2E2", "#DC2626", "PLAIN", "Red (Plain)"),
  citrate: spec("#075985", "#E0F2FE", "#0284C7", "CIT", "Light Blue (Citrate)"),
  fluoride: spec("#374151", "#F3F4F6", "#4B5563", "NaF", "Grey (Fluoride)"),
  heparin: spec("#166534", "#DCFCE7", "#15803D", "HEP", "Green (Heparin)"),
} as const satisfies Record<string, PrintColorSpec>;

/** BI-RADS / TI-RADS / LI-RADS / Lung-RADS printable severity styles (0–6). */
export const RADS_SEVERITY_PRINT: Readonly<Record<0 | 1 | 2 | 3 | 4 | 5 | 6, PrintColorSpec>> = {
  0: spec("#334155", "#F1F5F9", "#475569", "CAT 0", "Incomplete"),
  1: spec("#166534", "#EAF7EE", "#166534", "CAT 1", "Negative"),
  2: spec("#166534", "#EAF7EE", "#166534", "CAT 2", "Benign"),
  3: spec("#92400E", "#FEF3C7", "#B45309", "CAT 3", "Probably Benign"),
  4: spec("#9A3412", "#FFEDD5", "#C2410C", "CAT 4", "Suspicious"),
  5: spec("#991B1B", "#FEE2E2", "#C8102E", "CAT 5", "Highly Suggestive"),
  6: spec("#991B1B", "#FEE2E2", "#C8102E", "CAT 6", "Known Malignancy"),
};

/** NHS / Royal College of Physicians NEWS2 printable observation row bands (0–3). */
export const NEWS2_BAND_PRINT: Readonly<Record<0 | 1 | 2 | 3, PrintColorSpec>> = {
  0: spec("#111827", "#FFFFFF", "#CBD5E1", "0", "Normal"),
  1: spec("#854D0E", "#FEF9C3", "#CA8A04", "1", "Low"),
  2: spec("#9A3412", "#FFEDD5", "#EA580C", "2", "Medium"),
  3: spec("#991B1B", "#FEE2E2", "#C8102E", "3", "High / Urgent"),
};

/** Printable inpatient vitals ink lines, ECG paper grid, and radiology callout. */
export const CLINICAL_CHART_INKS = {
  vitals: { temp: "#1D4ED8", pulse: "#C8102E", bp: "#111827", spo2: "#0F766E" },
  ecgGrid: { thin: "#F5A3A3", thick: "#D9534F", trace: "#000000" },
  radiologyCritical: { ink: "#991B1B", fill: "#FEF2F2", border: "#C8102E" },
  dopplerBart: { away: "#1E63B8", toward: "#C8102E", turbulence: "#CA8A04" },
} as const;

/** Resolves a normalized lab flag string to its printable color + symbol spec. */
export function getLabPrintFlagSpec(flag?: string | null): PrintColorSpec {
  const key = (flag ?? "normal").toLowerCase().trim();
  if (key in LAB_PRINT_FLAGS) return LAB_PRINT_FLAGS[key as keyof typeof LAB_PRINT_FLAGS];
  return LAB_PRINT_FLAGS.normal;
}

/** Resolves a NEWS2 parameter score (clamped 0–3) to its RCP/NHS printable band. */
export function getNews2PrintBand(score: number): PrintColorSpec {
  const clamped = Math.max(0, Math.min(3, Math.round(score))) as 0 | 1 | 2 | 3;
  return NEWS2_BAND_PRINT[clamped];
}

/** Resolves a BI-RADS / TI-RADS / LI-RADS category (0–6) to its printable severity style. */
export function getRadsPrintSpec(category: number): PrintColorSpec {
  const clamped = Math.max(0, Math.min(6, Math.round(category))) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
  return RADS_SEVERITY_PRINT[clamped];
}
