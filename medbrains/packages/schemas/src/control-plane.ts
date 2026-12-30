import { z } from "zod";

/** Deployment substrate choices for preliminary hospital discovery. */
export const SUBSTRATE_VALUES = [
  "cloud_aws",
  "cloud_azure",
  "cloud_gcp",
  "on_prem_vm",
  "bare_metal",
  "sovereign_air_gap",
] as const;

/** Commercial package editions recommended by the Control Plane. */
export const EDITION_VALUES = [
  "clinic_starter",
  "multi_specialty_growth",
  "tertiary_enterprise",
  "sovereign_air_gap",
] as const;

/** Billing cadence options for hospital subscription quotes. */
export const BILLING_CYCLE_VALUES = ["monthly", "annual"] as const;

/** Zod 4 schema for the preliminary hospital intake questionnaire form. */
export const controlPlaneIntakeSchema = z
  .object({
    facility_name: z.string().trim().min(2, "Enter the hospital or clinic name"),
    country_code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "Use a 2-letter ISO country code"),
    campuses: z.number().int().min(1).max(250),
    total_beds: z.number().int().min(0).max(10_000),
    icu_beds: z.number().int().min(0).max(10_000),
    ot_rooms: z.number().int().min(0).max(500),
    clinical_seats: z.number().int().min(1).max(50_000),
    substrate: z.enum(SUBSTRATE_VALUES),
    dispenses_controlled_drugs: z.boolean(),
    offers_ultrasound_or_prenatal: z.boolean(),
    operates_blood_bank: z.boolean(),
    national_health_exchange: z.boolean(),
    seeks_hospital_accreditation: z.boolean(),
    has_24x7_emergency: z.boolean(),
    has_inhouse_lab: z.boolean(),
    has_inhouse_pharmacy: z.boolean(),
    has_radiology_pacs: z.boolean(),
    has_lis_analyzers: z.boolean(),
    needs_legacy_migration: z.boolean(),
    handheld_scanners: z.number().int().min(0).max(5_000),
  })
  .refine((v) => v.icu_beds <= v.total_beds, {
    message: "ICU beds cannot exceed total IPD beds",
    path: ["icu_beds"],
  });

export type ControlPlaneIntakeFormValues = z.infer<typeof controlPlaneIntakeSchema>;

/** Zod 4 schema for verifying or waiving one hospital go-live SOP step. */
export const sopTransitionFormSchema = z.object({
  actor: z.string().trim().min(2, "Enter the verifier or approver identifier"),
  note: z.string().trim().min(2, "Provide verification evidence or waiver rationale"),
});

export type SopTransitionFormValues = z.infer<typeof sopTransitionFormSchema>;

/** Zod 4 schema for the 4-axis commercial pricing calculator form. */
export const controlPlaneQuoteFormSchema = z.object({
  currency_code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Use a 3-letter ISO currency code"),
  edition: z.enum(EDITION_VALUES),
  campuses: z.number().int().min(1).max(250),
  total_beds: z.number().int().min(0).max(10_000),
  clinical_seats: z.number().int().min(1).max(50_000),
  billing_cycle: z.enum(BILLING_CYCLE_VALUES),
  sms_units: z.number().int().min(0),
  whatsapp_units: z.number().int().min(0),
  object_storage_gb: z.number().int().min(0),
  tax_label: z.string().trim().min(1, "Enter a tax label"),
  tax_rate_bps: z.number().int().min(0).max(10_000),
});

export type ControlPlaneQuoteFormValues = z.infer<typeof controlPlaneQuoteFormSchema>;

/** Zod 4 schema for offline post-quantum `.mblease` verification input. */
export const controlPlaneLeaseVerifySchema = z.object({
  lease_json: z.string().trim().min(2, "Paste a signed .mblease JSON payload"),
  key_ver: z.number().int().min(1),
  ed25519_pub_b64: z.string().trim().min(10, "Enter the Ed25519 public key (base64)"),
  ml_dsa_65_pub_b64: z.string().trim().min(10, "Enter the ML-DSA-65 public key (base64)"),
  min_lease_seq: z.number().int().min(0),
  min_revocation_epoch: z.number().int().min(0),
});

export type ControlPlaneLeaseVerifyFormValues = z.infer<typeof controlPlaneLeaseVerifySchema>;

/** Zod 4 schema for inline HIS hospital staff onboarding inside Control Plane Studio. */
export const hisStaffQuickAddSchema = z
  .object({
    full_name: z.string().trim().min(2, "Full name is required"),
    username: z
      .string()
      .trim()
      .min(3, "Username must be at least 3 characters")
      .regex(/^[a-zA-Z0-9._-]+$/, "Use letters, numbers, dots, hyphens, or underscores"),
    email: z.string().trim().email("Enter a valid work email"),
    password: z
      .string()
      .min(12, "Temporary password must be at least 12 characters")
      .max(128, "Temporary password must be at most 128 characters")
      .regex(/[A-Z]/, "Include at least one uppercase letter")
      .regex(/[a-z]/, "Include at least one lowercase letter")
      .regex(/[0-9]/, "Include at least one digit")
      .regex(/[^A-Za-z0-9]/, "Include at least one special character"),
    role: z.string().trim().min(1, "Select an active hospital role"),
  })
  .refine(
    (d) => d.username.length < 3 || !d.password.toLowerCase().includes(d.username.toLowerCase()),
    { path: ["password"], message: "Password must not contain the username" },
  );

export type HisStaffQuickAddValues = z.infer<typeof hisStaffQuickAddSchema>;
