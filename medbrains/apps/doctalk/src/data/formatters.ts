/**
 * Pure clinical document format converters turning any DocTalk consultation draft or
 * signed Case Sheet into clean, ready-to-share clinical formats (SOAP Case Sheet,
 * e-Prescription Slip, Lab Requisition, Referral Letter, Medical Certificate,
 * WhatsApp Summary, and FHIR R4 JSON Bundle).
 */
import type { CaseSheetRecord, ClinicProfile } from "../store/clinicTypes";
import { COUNTRY_PACKS } from "./packs";

export type ClinicalFormat =
  | "soap"
  | "rx"
  | "lab"
  | "referral"
  | "certificate"
  | "whatsapp"
  | "fhir";

export interface FormattedDocument {
  format: ClinicalFormat;
  title: string;
  filename: string;
  mimeType: string;
  content: string;
}

export const CLINICAL_FORMAT_OPTIONS: Array<{ value: ClinicalFormat; label: string }> = [
  { value: "soap", label: "Case Sheet (SOAP)" },
  { value: "rx", label: "e-Rx Slip" },
  { value: "lab", label: "Lab Requisition" },
  { value: "referral", label: "Referral Letter" },
  { value: "certificate", label: "Medical Certificate" },
  { value: "whatsapp", label: "WhatsApp Summary" },
  { value: "fhir", label: "FHIR R4 JSON" },
];

/** Formats an array of clinical lines into numbered bullets or a fallback label. */
function numberedLines(items: string[], emptyLabel: string): string {
  if (items.length === 0) return `  - ${emptyLabel}`;
  return items.map((item, idx) => `  ${idx + 1}. ${item}`).join("\n");
}

/** Builds a clean ABDM/EMR-interoperable FHIR R4 Bundle JSON for the visit. */
function buildFhirBundle(clinic: ClinicProfile, sheet: CaseSheetRecord): string {
  const bundle = {
    resourceType: "Bundle",
    id: `doctalk-${sheet.id}`,
    type: "document",
    timestamp: new Date().toISOString(),
    entry: [
      {
        resource: {
          resourceType: "Composition",
          status: "final",
          title: `OPD Clinical Case Sheet — ${clinic.name}`,
          date: sheet.date,
          author: [{ display: `${clinic.doctor} (${clinic.name})` }],
          subject: { display: sheet.patient },
          section: [
            {
              title: "Allergies",
              text: { status: "generated", div: sheet.allergies.join(", ") || "NKDA" },
            },
            { title: "Vitals", text: { status: "generated", div: sheet.vitals } },
            { title: "Assessment", text: { status: "generated", div: sheet.assessment } },
            { title: "Plan", text: { status: "generated", div: sheet.plan } },
          ],
        },
      },
      ...sheet.meds.map((med, i) => ({
        resource: {
          resourceType: "MedicationRequest",
          id: `rx-${i + 1}`,
          status: "active",
          intent: "order",
          medicationCodeableConcept: { text: med },
          subject: { display: sheet.patient },
        },
      })),
      ...sheet.labs.map((lab, i) => ({
        resource: {
          resourceType: "ServiceRequest",
          id: `lab-${i + 1}`,
          status: "active",
          intent: "order",
          code: { text: lab },
          subject: { display: sheet.patient },
        },
      })),
    ],
  };
  return JSON.stringify(bundle, null, 2);
}

/** Converts a CaseSheetRecord into any of the 7 clean clinical output formats. */
export function convertCaseSheetFormat(
  format: ClinicalFormat,
  clinic: ClinicProfile,
  sheet: CaseSheetRecord,
): FormattedDocument {
  const pack = COUNTRY_PACKS[clinic.country];
  const safePatient =
    sheet.patient
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 32) || "patient";
  const allergyText =
    sheet.allergies.length > 0 ? sheet.allergies.join(", ") : "NKDA (No Known Drug Allergy)";
  const header = `${clinic.name}\n${clinic.doctor} · ${pack.name} (${pack.regulator})\nDate: ${sheet.date} · Patient: ${sheet.patient}`;

  if (format === "rx") {
    return {
      format,
      title: "e-Prescription Slip (WHO INN)",
      filename: `${safePatient}-prescription.txt`,
      mimeType: "text/plain;charset=utf-8",
      content: [
        "e-PRESCRIPTION SLIP",
        header,
        `ALLERGIES: ${allergyText}`,
        "",
        "Rx (Medicines):",
        numberedLines(sheet.meds, "No medicines prescribed"),
        "",
        `Instructions & Follow-Up:\n  ${sheet.plan}`,
        "",
        `Signed: ${clinic.doctor}`,
      ].join("\n"),
    };
  }

  if (format === "lab") {
    return {
      format,
      title: "Laboratory Investigation Requisition",
      filename: `${safePatient}-lab-order.txt`,
      mimeType: "text/plain;charset=utf-8",
      content: [
        "LABORATORY REQUISITION SLIP",
        header,
        `Clinical Summary / Vitals: ${sheet.vitals}`,
        `Provisional Diagnosis: ${sheet.assessment}`,
        "",
        "Requested Investigations:",
        numberedLines(sheet.labs, "No lab investigations ordered"),
        "",
        `Requested by: ${clinic.doctor}`,
      ].join("\n"),
    };
  }

  if (format === "referral") {
    return {
      format,
      title: "Specialist Referral Letter",
      filename: `${safePatient}-referral.txt`,
      mimeType: "text/plain;charset=utf-8",
      content: [
        "SPECIALIST REFERRAL LETTER",
        header,
        "",
        "Dear Colleague,",
        "",
        `Thank you for evaluating ${sheet.patient}, seen at ${clinic.name} on ${sheet.date}.`,
        "",
        `Vitals: ${sheet.vitals}`,
        `Known Allergies: ${allergyText}`,
        `Provisional Assessment: ${sheet.assessment}`,
        ...(sheet.specialtyNote ? [`Clinical Findings: ${sheet.specialtyNote}`] : []),
        "",
        "Current / Initiated Treatment:",
        numberedLines(sheet.meds, "None initiated"),
        "",
        "Investigations Ordered:",
        numberedLines(sheet.labs, "None ordered"),
        "",
        `Plan / Reason for Referral:\n  ${sheet.plan}`,
        "",
        `Warm regards,\n${clinic.doctor}\n${clinic.name}`,
      ].join("\n"),
    };
  }

  if (format === "certificate") {
    return {
      format,
      title: "Medical Rest / Fitness Certificate",
      filename: `${safePatient}-medical-certificate.txt`,
      mimeType: "text/plain;charset=utf-8",
      content: [
        "MEDICAL CERTIFICATE",
        header,
        "",
        "TO WHOM IT MAY CONCERN,",
        "",
        `This is to certify that ${sheet.patient} was examined at ${clinic.name} on ${sheet.date} ` +
          `for ${sheet.assessment}.`,
        "",
        `Clinical Advice: ${sheet.plan}`,
        "",
        "The patient is advised appropriate rest and follow-up as indicated above.",
        "",
        `Signature of Attending Doctor: ${clinic.doctor}`,
        `Facility: ${clinic.name}`,
      ].join("\n"),
    };
  }

  if (format === "whatsapp") {
    return {
      format,
      title: "Patient WhatsApp Visit Summary",
      filename: `${safePatient}-whatsapp-summary.txt`,
      mimeType: "text/plain;charset=utf-8",
      content: [
        `Visit Summary — ${clinic.name}`,
        `Doctor: ${clinic.doctor}`,
        `Patient: ${sheet.patient} (${sheet.date})`,
        `Allergies: ${allergyText}`,
        `Assessment: ${sheet.assessment}`,
        `Medicines: ${sheet.meds.join("; ") || "None"}`,
        `Lab Tests: ${sheet.labs.join("; ") || "None"}`,
        `Next Steps: ${sheet.plan}`,
      ].join("\n"),
    };
  }

  if (format === "fhir") {
    return {
      format,
      title: "FHIR R4 Clinical Bundle (JSON)",
      filename: `${safePatient}-fhir-r4.json`,
      mimeType: "application/json;charset=utf-8",
      content: buildFhirBundle(clinic, sheet),
    };
  }

  return {
    format: "soap",
    title: "Clinical Case Sheet (SOAP)",
    filename: `${safePatient}-case-sheet.txt`,
    mimeType: "text/plain;charset=utf-8",
    content: [
      "CLINICAL CASE SHEET (SOAP)",
      header,
      `ALLERGIES: ${allergyText}`,
      "",
      `Objective / Vitals:\n  ${sheet.vitals}`,
      ...(sheet.specialtyNote ? ["", `Specialty Notes:\n  ${sheet.specialtyNote}`] : []),
      "",
      `Assessment:\n  ${sheet.assessment}`,
      "",
      "Prescriptions (e-Rx):",
      numberedLines(sheet.meds, "None"),
      "",
      "Laboratory Orders:",
      numberedLines(sheet.labs, "None"),
      "",
      `Plan & Follow-Up:\n  ${sheet.plan}`,
      "",
      `Signed: ${clinic.doctor}`,
    ].join("\n"),
  };
}
