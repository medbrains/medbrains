import { describe, expect, it } from "vitest";
import {
  controlPlaneIntakeSchema,
  controlPlaneLeaseVerifySchema,
  controlPlaneQuoteFormSchema,
  sopTransitionFormSchema,
} from "./control-plane";

describe("control-plane Zod schemas", () => {
  it("normalizes uppercase ISO-2 country and rejects out-of-range intake values", () => {
    const ok = controlPlaneIntakeSchema.parse({
      facility_name: "City General",
      country_code: "in",
      campuses: 1,
      total_beds: 100,
      icu_beds: 12,
      ot_rooms: 3,
      clinical_seats: 150,
      substrate: "bare_metal",
      dispenses_controlled_drugs: true,
      offers_ultrasound_or_prenatal: false,
      operates_blood_bank: false,
      national_health_exchange: true,
      seeks_hospital_accreditation: true,
      has_24x7_emergency: true,
      has_inhouse_lab: true,
      has_inhouse_pharmacy: true,
      has_radiology_pacs: true,
      has_lis_analyzers: false,
      needs_legacy_migration: false,
      handheld_scanners: 4,
    });
    expect(ok.country_code).toBe("IN");
    expect(controlPlaneIntakeSchema.safeParse({ ...ok, campuses: 0 }).success).toBe(false);
    expect(
      controlPlaneIntakeSchema.safeParse({ ...ok, total_beds: 10, icu_beds: 25 }).success,
    ).toBe(false);
  });

  it("validates SOP sign-off, 4-axis quote, and hybrid PQ lease verifier forms", () => {
    expect(sopTransitionFormSchema.safeParse({ actor: "", note: "ok" }).success).toBe(false);
    expect(sopTransitionFormSchema.safeParse({ actor: "ops", note: "PCR7 ok" }).success).toBe(true);
    const quote = controlPlaneQuoteFormSchema.parse({
      currency_code: "usd",
      edition: "multi_specialty_growth",
      campuses: 1,
      total_beds: 80,
      clinical_seats: 120,
      billing_cycle: "annual",
      sms_units: 1000,
      whatsapp_units: 500,
      object_storage_gb: 100,
      tax_label: "standard_tax",
      tax_rate_bps: 1800,
    });
    expect(quote.currency_code).toBe("USD");
    expect(
      controlPlaneLeaseVerifySchema.safeParse({
        lease_json: "{}",
        key_ver: 1,
        ed25519_pub_b64: "QUFBQUFBQUFBQUFBQUFBQQ==",
        ml_dsa_65_pub_b64: "QkJCQkJCQkJCQkJCQkJCQg==",
        min_lease_seq: 1,
        min_revocation_epoch: 1,
      }).success,
    ).toBe(true);
  });
});
