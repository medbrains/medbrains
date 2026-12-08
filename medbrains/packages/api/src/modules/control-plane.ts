/** The `/control-plane` API area: onboarding intake, SOP DAGs, 4-axis pricing, and PQ leases. */
import { request } from "../client.js";

export type DeploymentSubstrate =
  | "cloud_aws"
  | "cloud_azure"
  | "cloud_gcp"
  | "on_prem_vm"
  | "bare_metal"
  | "sovereign_air_gap";

export type PackageEdition =
  | "clinic_starter"
  | "multi_specialty_growth"
  | "tertiary_enterprise"
  | "sovereign_air_gap";

export type BrickState = "enabled" | "provisioning" | "read_only_archive" | "disabled";

export type BillingCycle = "monthly" | "annual";

export interface RegulatoryFlags {
  dispenses_controlled_drugs: boolean;
  offers_ultrasound_or_prenatal: boolean;
  operates_blood_bank: boolean;
  national_health_exchange: boolean;
  seeks_hospital_accreditation: boolean;
  has_24x7_emergency: boolean;
}

export interface IntakeProfile {
  facility_name: string;
  country_code: string;
  campuses: number;
  total_beds: number;
  icu_beds: number;
  ot_rooms: number;
  clinical_seats: number;
  substrate: DeploymentSubstrate;
  regulatory: RegulatoryFlags;
  has_inhouse_lab: boolean;
  has_inhouse_pharmacy: boolean;
  has_radiology_pacs: boolean;
  has_lis_analyzers: boolean;
  needs_legacy_migration: boolean;
  handheld_scanners: number;
  extra_bricks: string[];
}

export interface SetupBlueprint {
  facility_name: string;
  edition: PackageEdition;
  substrate: DeploymentSubstrate;
  bricks: string[];
  compliance_tracks: string[];
  hardware: {
    main_servers: number;
    ha_standby_nodes: number;
    critical_manual_workstations: number;
    handheld_scanners: number;
  };
  advisories: string[];
}

export type StepStatus =
  | { state: "pending" }
  | { state: "in_progress" }
  | { state: "blocked"; reason: string }
  | { state: "verified"; by: string; evidence: string }
  | { state: "waived"; by: string; reason: string };

export interface SopStep {
  id: string;
  phase: string;
  title: string;
  owner: string;
  verification: string;
  depends_on: string[];
  blocking_for_go_live: boolean;
  status: StepStatus;
}

export interface SopChecklist {
  facility_name: string;
  steps: SopStep[];
}

export interface GoLiveReadiness {
  total_steps: number;
  completed_steps: number;
  blocking_remaining: number;
  ready_for_go_live: boolean;
  next_actionable_ids: string[];
}

export interface IntakeEvaluationResponse {
  blueprint: SetupBlueprint;
  checklist: SopChecklist;
  readiness: GoLiveReadiness;
}

export interface SopTransitionResponse {
  checklist: SopChecklist;
  readiness: GoLiveReadiness;
}

export interface PriceCatalog {
  currency_code: string;
  minor_unit_exponent: number;
  edition_base_minor: Record<string, number>;
  default_brick_minor: number;
  brick_overrides_minor: Record<string, number>;
  capacity_bands: { up_to: number; unit_price_minor: number }[];
  meter_rates: {
    sms_unit_minor: number;
    whatsapp_unit_minor: number;
    ai_thousand_tokens_minor: number;
    compose_thousand_calls_minor: number;
    object_storage_gb_minor: number;
    backup_storage_gb_minor: number;
  };
  annual_discount_bps: number;
  multi_campus_discount_bps: number;
}

export interface QuoteRequest {
  edition: PackageEdition;
  campuses: number;
  total_beds: number;
  clinical_seats: number;
  bricks: Record<string, BrickState>;
  metered: {
    sms_units: number;
    whatsapp_units: number;
    ai_tokens_thousands: number;
    compose_api_thousands: number;
    object_storage_gb: number;
    backup_storage_gb: number;
  };
  billing_cycle: BillingCycle;
  tax_components: { label: string; rate_bps: number }[];
}

export interface PricingQuote {
  currency_code: string;
  minor_unit_exponent: number;
  billing_cycle: BillingCycle;
  items: {
    axis: string;
    code: string;
    quantity: number;
    unit_minor: number;
    amount_minor: number;
  }[];
  monthly_subtotal_minor: number;
  cycle_subtotal_minor: number;
  discount_minor: number;
  net_before_tax_minor: number;
  tax_lines: { label: string; rate_bps: number; amount_minor: number }[];
  total_minor: number;
}

export interface ControlPlaneCapabilities {
  api_version: string;
  lease_format_version: number;
  hybrid_algorithms: string[];
}

export interface HybridLeaseSignatures {
  sig_alg: string;
  key_ver: number;
  ed25519_b64: string;
  ml_dsa_65_b64: string;
}

export interface SignedLease {
  payload: Record<string, unknown>;
  signatures: HybridLeaseSignatures;
}

export interface LeaseVerifyResponse {
  status: { state: "active" } | { state: "grace"; expires_at_unix: number } | { state: "expired" };
  lease_seq: number;
  revocation_epoch: number;
  brick_count: number;
  verified_at_unix: number;
  diagnostic_only: boolean;
}

export type InfraProvider =
  | "aws"
  | "azure"
  | "gcp"
  | "vultr_bare_metal"
  | "ovh_bare_metal"
  | "sovereign_on_prem";
export type RegionZone =
  | "south_asia"
  | "north_america"
  | "europe"
  | "southeast_asia"
  | "middle_east";
export type PriceSourceKind =
  | "live_provider_api"
  | "cached_provider_api"
  | "official_calculator_link"
  | "offline_hardware_bom";

export interface InfraSizingInput {
  campuses: number;
  total_beds: number;
  icu_beds: number;
  clinical_seats: number;
  has_radiology_pacs: boolean;
  high_availability: boolean;
}

export interface InfraSizingSpec {
  app_vcpu: number;
  app_ram_gb: number;
  app_nodes: number;
  db_vcpu: number;
  db_ram_gb: number;
  db_ha_standby: boolean;
  block_storage_gb: number;
  object_storage_gb: number;
  backup_storage_gb: number;
  azure_vm_sku: string;
  aws_instance_type: string;
  gcp_machine_type: string;
}

export interface InfraProviderEstimate {
  provider: InfraProvider;
  region: string;
  currency_code: string;
  minor_unit_exponent: number;
  source: PriceSourceKind;
  fetched_at_unix: number | null;
  calculator_url: string;
  sizing: InfraSizingSpec;
  items: {
    category: string;
    provider_sku: string;
    description: string;
    quantity: number;
    unit_monthly_minor: number;
    monthly_minor: number;
  }[];
  monthly_total_minor: number | null;
  notes: string[];
}

export interface InfraEstimateRequest {
  sizing: InfraSizingInput;
  zone: RegionZone;
  providers: InfraProvider[];
  currency_code: string;
  minor_unit_exponent: number;
}

export interface InfraEstimateResponse {
  sizing: InfraSizingSpec;
  estimates: InfraProviderEstimate[];
}

export const controlPlaneApi = {
  /** Fetches Control Plane API capabilities and PQ lease format metadata. */
  getControlPlaneCapabilities: () =>
    request<ControlPlaneCapabilities>("/control-plane/capabilities"),
  /** Evaluates a preliminary hospital intake profile into a setup blueprint and SOP DAG. */
  evaluateControlPlaneIntake: (profile: IntakeProfile) =>
    request<IntakeEvaluationResponse>("/control-plane/intake/evaluate", {
      method: "POST",
      body: JSON.stringify(profile),
    }),
  /** Applies a DAG-checked status transition to one hospital go-live SOP step. */
  transitionControlPlaneSop: (body: {
    checklist: SopChecklist;
    step_id: string;
    new_status: StepStatus;
  }) =>
    request<SopTransitionResponse>("/control-plane/sop/transition", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  /** Calculates an itemized 4-axis commercial quote in integer minor currency units. */
  calculateControlPlaneQuote: (body: { catalog: PriceCatalog; request: QuoteRequest }) =>
    request<PricingQuote>("/control-plane/pricing/quote", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  /** Compares live official cloud & bare-metal infrastructure costs across providers and regions. */
  estimateControlPlaneInfra: (body: InfraEstimateRequest) =>
    request<InfraEstimateResponse>("/control-plane/pricing/infrastructure", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  /** Runs a diagnostic PQ `.mblease` check against the server wall clock. */
  verifyControlPlaneLease: (body: {
    signed_lease: SignedLease;
    key_ver: number;
    ed25519_pub_b64: string;
    ml_dsa_65_pub_b64: string;
    watermark: {
      min_lease_seq: number;
      min_revocation_epoch: number;
      max_observed_unix: number;
    };
  }) =>
    request<LeaseVerifyResponse>("/control-plane/lease/verify", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
