import type { OpdPrescriptionPrintData, PrintSignatureData } from "@medbrains/types";
import { describe, expect, it } from "vitest";
import { renderOpdPrescription } from "./prescription-page";

const signature: PrintSignatureData = {
  signed_at: "2026-12-03T04:30:00Z",
  signer_name: "Dr Kavya Example",
  signer_registration: "SYN-0001",
  display_image_url: "data:image/png;base64,AAAA",
  display_block: null,
  verify_ref: "abcdef0123456789",
  verify_url: "https://example.org/verify/abcdef",
  legal_class: "clinical",
};

/** A long synthetic prescription: forty lines, rich-text advice, timing JSON. */
function longPrescription(): OpdPrescriptionPrintData {
  const line = (i: number) => ({
    drug_name: `Synthetic drug ${i} 500 mg`,
    generic_name: "Examplecillin",
    dose: "1 tab",
    route: "Oral",
    frequency: "1-0-1",
    duration: "5 days",
    quantity: 10,
    instructions: '{"_v":1,"food_timing":"after_food","time_slots":["morning","night"]}',
    is_controlled: i === 3,
    schedule: null,
  });
  return {
    patient_name: "Synthetic Patient",
    uhid: "SYN-UHID-1",
    age_display: "58 Y",
    gender: "male",
    phone: null,
    address: null,
    encounter_date: "03-Dec-2026 10:15",
    encounter_number: null,
    department: "General Medicine",
    doctor_name: "Dr Kavya Example",
    doctor_registration_number: "SYN-0001",
    doctor_qualification: "MBBS, MD",
    chief_complaints: "<p>Headache</p>",
    examination_findings: null,
    diagnosis: "Essential hypertension",
    icd_codes: ["ICD-10 I10"],
    medications: Array.from({ length: 40 }, (_, i) => line(i + 1)),
    advice: "<p>Salt restriction. <b>Home BP log</b> twice daily.</p><ul><li>Walk daily</li></ul>",
    follow_up_date: "17-Dec-2026",
    follow_up_instructions: null,
    referral_notes: null,
    vitals: null,
    doctor_signature_url: null,
    hospital_name: "Hospital 2",
    hospital_logo_url: "data:image/png;base64,AAAA",
    hospital_address: "1 Example Road",
    hospital_phone: null,
    signatures: [signature],
  } as OpdPrescriptionPrintData;
}

/** The page's visible text, as the print window would show it. */
function textOf(body: string): string {
  return new DOMParser().parseFromString(body, "text/html").body.textContent ?? "";
}

describe("the printed prescription from the encounter menu", () => {
  const page = renderOpdPrescription(longPrescription());
  const doc = new DOMParser().parseFromString(page.body, "text/html");

  it("repeats the patient's two identifiers and the title on every page", () => {
    const running = doc.querySelector("table.frame > thead")?.textContent ?? "";
    expect(running).toContain("Synthetic Patient");
    expect(running).toContain("SYN-UHID-1");
    expect(running).toContain("58 Y / Male");
    expect(running).toContain("Prescription");
    expect(page.css).toMatch(/table\.frame > thead \{ display: table-header-group; \}/);
    expect(page.css).toMatch(/counter\(page\) " of " counter\(pages\)/);
    expect(page.css).toMatch(/@page \{ size: A4;/);
  });

  it("never splits a medicine row, and repeats the table header on each page", () => {
    expect(doc.querySelectorAll("table.rows tbody tr")).toHaveLength(40);
    expect(page.css).toMatch(/tr, img, svg, \.keep \{ break-inside: avoid; \}/);
    expect(page.css).toMatch(/table\.rows thead \{ display: table-header-group; \}/);
    expect(page.css).toMatch(/h2 \{[^}]*break-after: avoid;/);
  });

  it("keeps the advice and the signature together, signed in words with a verify QR", () => {
    const closing = doc.querySelector(".closing");
    expect(page.css).toMatch(/\.closing \{ break-inside: avoid; break-before: avoid; \}/);
    expect(closing?.textContent).toContain("Salt restriction. Home BP log twice daily.");
    expect(closing?.textContent).toMatch(
      /Signed in MedBrains by Dr Kavya Example, Reg\. no\. SYN-0001/,
    );
    expect(closing?.querySelector(".verify-qr svg")).not.toBeNull();
  });

  it("prints words, never markup, timing JSON or an image as text", () => {
    const text = textOf(page.body);
    expect(text).not.toContain("<p>");
    expect(text).not.toContain('"_v"');
    expect(text).not.toContain("base64");
    expect(text).toContain("NDPS");
    expect(doc.querySelector(".lh img")?.getAttribute("alt")).toBe("Hospital 2 logo");
  });
});
