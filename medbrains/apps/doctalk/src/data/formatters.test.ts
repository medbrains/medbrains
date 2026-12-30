import { describe, expect, it } from "vitest";
import type { CaseSheetRecord, ClinicProfile } from "../store/clinicTypes";
import { convertCaseSheetFormat } from "./formatters";

const clinic: ClinicProfile = {
  name: "City Care Clinic",
  code: "CITYCARE",
  doctor: "Dr. Kavitha R., MD",
  server: "https://api.docta.lk",
  country: "IN",
  specialty: "allopathy",
  consultFee: 500,
  taxRate: 0,
  invoicePrefix: "INV",
  payModes: "UPI, Cash",
  upiId: "citycare@upi",
  opdMorning: "09:00-13:00",
  opdEvening: "17:00-20:30",
  slotMinutes: 15,
  maxWalkins: 40,
  liveConnectedServer: "",
};

const sheet: CaseSheetRecord = {
  id: "cs-1",
  visitId: "v-1",
  date: "2026-12-26",
  patient: "Arjun K. (34M)",
  allergies: ["Penicillin"],
  vitals: "Temp 100.2°F · SpO2 98% · BP 122/78",
  specialtyNote: "No chest tightness",
  assessment: "Acute viral URI [J06.9]",
  plan: "Hydrate well, review in 3 days.",
  meds: ["Tab. Paracetamol 650mg SOS"],
  labs: ["CBC + CRP"],
};

describe("convertCaseSheetFormat", () => {
  it("converts a consultation into e-Rx, Lab Slip, Referral, Certificate, and WhatsApp cleanly", () => {
    expect(convertCaseSheetFormat("rx", clinic, sheet).content).toContain("e-PRESCRIPTION SLIP");
    expect(convertCaseSheetFormat("rx", clinic, sheet).content).toContain("Penicillin");
    expect(convertCaseSheetFormat("lab", clinic, sheet).content).toContain("CBC + CRP");
    expect(convertCaseSheetFormat("referral", clinic, sheet).content).toContain("Dear Colleague,");
    expect(convertCaseSheetFormat("certificate", clinic, sheet).content).toContain(
      "MEDICAL CERTIFICATE",
    );
    expect(convertCaseSheetFormat("whatsapp", clinic, sheet).content).toContain(
      "Visit Summary — City Care Clinic",
    );
  });

  it("outputs valid FHIR R4 Bundle JSON with Composition, MedicationRequest, and ServiceRequest", () => {
    const doc = convertCaseSheetFormat("fhir", clinic, sheet);
    const parsed = JSON.parse(doc.content) as {
      resourceType: string;
      entry: Array<{ resource: { resourceType: string } }>;
    };
    expect(parsed.resourceType).toBe("Bundle");
    expect(parsed.entry.map((e) => e.resource.resourceType)).toEqual([
      "Composition",
      "MedicationRequest",
      "ServiceRequest",
    ]);
  });
});
