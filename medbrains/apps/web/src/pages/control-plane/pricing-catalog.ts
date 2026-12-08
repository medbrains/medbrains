/** Reference pricing catalog defaults and ISO-4217 minor-unit formatting helpers (CP-1d). */
import type { PriceCatalog } from "@medbrains/api/modules/control-plane";
import type { ControlPlaneQuoteFormValues } from "@medbrains/schemas";

export const EDITION_OPTIONS = [
  { value: "clinic_starter", label: "Clinic Starter" },
  { value: "multi_specialty_growth", label: "Multi-Specialty Growth" },
  { value: "tertiary_enterprise", label: "Tertiary Enterprise" },
  { value: "sovereign_air_gap", label: "Sovereign Air-Gap" },
] as const;

export const CYCLE_OPTIONS = [
  { value: "monthly", label: "Monthly" },
  { value: "annual", label: "Annual (10% discount)" },
] as const;

export const DEFAULT_QUOTE_VALUES: ControlPlaneQuoteFormValues = {
  currency_code: "USD",
  edition: "multi_specialty_growth",
  campuses: 1,
  total_beds: 100,
  clinical_seats: 150,
  billing_cycle: "annual",
  sms_units: 2_000,
  whatsapp_units: 1_000,
  object_storage_gb: 200,
  tax_label: "standard_tax",
  tax_rate_bps: 1_800,
};

/** Derives the ISO-4217 minor-unit decimal exponent (0 for JPY, 3 for KWD, 2 otherwise). */
export function currencyMinorExponent(code: string): number {
  try {
    const d = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code.trim().toUpperCase(),
    }).resolvedOptions().maximumFractionDigits;
    return typeof d === "number" ? d : 2;
  } catch {
    return 2;
  }
}

/** Formats integer minor currency units into a decimal string using ISO currency code. */
export function formatMinor(minor: number, exponent: number, currency: string): string {
  return `${currency} ${(minor / 10 ** exponent).toFixed(exponent)}`;
}

/** Builds an illustrative 4-axis reference catalog scaled to the currency's ISO exponent. */
export function defaultCatalog(currencyCode: string): PriceCatalog {
  const code = currencyCode.trim().toUpperCase();
  const exp = currencyMinorExponent(code);
  /** Scales a 2-decimal minor-unit amount to the target exponent (minimum 1 for positive rates). */
  const s = (n: number) =>
    exp >= 2 ? n * 10 ** (exp - 2) : n === 0 ? 0 : Math.max(1, Math.round(n / 10 ** (2 - exp)));
  return {
    currency_code: code,
    minor_unit_exponent: exp,
    edition_base_minor: {
      clinic_starter: s(15_000),
      multi_specialty_growth: s(60_000),
      tertiary_enterprise: s(150_000),
      sovereign_air_gap: s(220_000),
    },
    default_brick_minor: s(6_000),
    brick_overrides_minor: { pharmacy: s(9_000), ipd: s(10_000) },
    capacity_bands: [
      { up_to: 50, unit_price_minor: s(500) },
      { up_to: 200, unit_price_minor: s(350) },
      { up_to: 10_000, unit_price_minor: s(250) },
    ],
    meter_rates: {
      sms_unit_minor: s(2),
      whatsapp_unit_minor: s(5),
      ai_thousand_tokens_minor: s(10),
      compose_thousand_calls_minor: s(20),
      object_storage_gb_minor: s(15),
      backup_storage_gb_minor: s(10),
    },
    annual_discount_bps: 1_000,
    multi_campus_discount_bps: 500,
  };
}
