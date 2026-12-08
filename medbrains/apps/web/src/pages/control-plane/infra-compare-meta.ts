/** Metadata, region labels, provenance styles, and formatting helpers for infra comparison (CP-2a.4a). */
import type {
  InfraProvider,
  InfraProviderEstimate,
  PriceSourceKind,
  RegionZone,
} from "@medbrains/api/modules/control-plane";
import type { BadgeTone } from "@/components/ui";
import { formatMinor } from "./pricing-catalog";

export const INFRA_PROVIDER_IDS: InfraProvider[] = [
  "azure",
  "vultr_bare_metal",
  "aws",
  "gcp",
  "ovh_bare_metal",
  "sovereign_on_prem",
];

export const INFRA_PROVIDER_LABELS: Record<InfraProvider, string> = {
  azure: "Microsoft Azure",
  vultr_bare_metal: "Vultr Bare Metal",
  aws: "Amazon AWS",
  gcp: "Google Cloud",
  ovh_bare_metal: "OVHcloud Bare Metal",
  sovereign_on_prem: "Sovereign On-Prem",
};

export const INFRA_REGION_OPTIONS: { value: RegionZone; label: string }[] = [
  { value: "south_asia", label: "South Asia (Mumbai / Pune)" },
  { value: "north_america", label: "North America (US East)" },
  { value: "europe", label: "Europe (Frankfurt / West EU)" },
  { value: "southeast_asia", label: "Southeast Asia (Singapore)" },
  { value: "middle_east", label: "Middle East (UAE)" },
];

export const INFRA_CURRENCY_OPTIONS = ["USD", "INR", "EUR", "GBP", "AED", "JPY"];

export const INFRA_SOURCE_META: Record<PriceSourceKind, [string, BadgeTone]> = {
  live_provider_api: ["Live API", "success"],
  cached_provider_api: ["Cached API", "info"],
  official_calculator_link: ["Official calculator", "warning"],
  offline_hardware_bom: ["On-prem BOM", "accent"],
};

/** Checks whether a Select value is a valid `RegionZone`. */
export function isRegionZone(value: string): value is RegionZone {
  return INFRA_REGION_OPTIONS.some((o) => o.value === value);
}

/** Formats a provider estimate's monthly total or returns an honest fallback label. */
export function formatInfraTotal(
  est: Pick<InfraProviderEstimate, "monthly_total_minor" | "minor_unit_exponent" | "currency_code">,
): string {
  if (est.monthly_total_minor === null) return "Calculator / BOM";
  return formatMinor(est.monthly_total_minor, est.minor_unit_exponent, est.currency_code);
}

/** Validates that an external vendor calculator URL uses `https://` before rendering a link. */
export function safeCalculatorUrl(url: string): string | null {
  return url.startsWith("https://") ? url : null;
}
