import { describe, expect, it } from "vitest";
import {
  buildUpiUri,
  buildWhatsAppUrl,
  CLINICAL_TEMPLATES,
  detectAllergyClash,
  extractClinicalFromTranscript,
} from "./clinicalHelpers";

describe("DocTalk clinical helpers", () => {
  it("detects direct and cross-reactive drug allergies while ignoring NKDA", () => {
    expect(detectAllergyClash("Tab. Amoxicillin 500mg", ["Penicillin"])).toContain(
      "cross-reactivity",
    );
    expect(detectAllergyClash("Tab. Ibuprofen 400mg", ["NSAID"])).toContain("cross-reactivity");
    expect(detectAllergyClash("Tab. Paracetamol 650mg", ["Penicillin"])).toBeNull();
    expect(detectAllergyClash("Tab. Paracetamol 650mg", ["NKDA"])).toBeNull();
  });

  it("extracts vitals, SOAP assessment, and order suggestions from transcripts", () => {
    const uri = extractClinicalFromTranscript(
      "Patient: Fever 100.4 F, SpO2 98%, BP 120/80, dry cough.",
    );
    expect(uri.vitals).toContain("100.4 F");
    expect(uri.vitals).toContain("98%");
    expect(uri.assessment).toContain("J06.9");
    expect(uri.suggestedMeds.length).toBeGreaterThan(0);

    const dm = extractClinicalFromTranscript(
      "Patient: HbA1c dropped to 7.1%, continuing Metformin 500mg BD, BP 130/82.",
    );
    expect(dm.assessment).toContain("E11.9");
    expect(dm.vitals).toBe("BP 130/82");
    expect(dm.vitals).not.toContain("98%");
    expect(dm.vitals).not.toContain("98.6");
    expect(dm.suggestedLabs).toContain("HbA1c + Fasting Glucose");
  });

  it("never fabricates vitals or default diagnoses on unrecognized transcripts", () => {
    const chestPain = extractClinicalFromTranscript(
      "Severe crushing chest pain radiating to left arm for 30 minutes.",
    );
    expect(chestPain.vitals).toBe("");
    expect(chestPain.assessment).toBe("");
    expect(chestPain.plan).toBe("");
    expect(chestPain.suggestedMeds).toEqual([]);
    expect(chestPain.suggestedLabs).toEqual([]);
  });

  it("provides clinical protocol templates, WhatsApp URLs, and NPCI UPI URIs", () => {
    expect(CLINICAL_TEMPLATES.length).toBeGreaterThanOrEqual(5);
    expect(buildWhatsAppUrl("9876543210", "Hello")).toContain("https://wa.me/919876543210?text=");
    expect(buildWhatsAppUrl("771234567", "Hi", "94")).toContain("https://wa.me/");
    const upi = buildUpiUri("citycare@upi", "City Care Clinic", 650, "DT-INV-1001");
    expect(upi).toContain("upi://pay?");
    expect(upi).toContain("pa=citycare%40upi");
    expect(upi).toContain("am=650.00");
  });
});
