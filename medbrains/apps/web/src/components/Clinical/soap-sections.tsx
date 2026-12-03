/** A consultation row's column holding one SOAP part. */
export type SoapSectionKey = "chief_complaint" | "examination" | "history" | "plan";

/** The four parts of a SOAP note, in the order a doctor reads them, under full headings.
 *  The consultation row's columns do not match the parts: `history` holds the Assessment. */
export const SOAP_SECTIONS: Array<{ key: SoapSectionKey; heading: string }> = [
  { key: "chief_complaint", heading: "Subjective (history, complaints)" },
  { key: "examination", heading: "Objective (exam, vitals)" },
  { key: "history", heading: "Assessment (diagnosis)" },
  { key: "plan", heading: "Plan (treatment, advice, follow-up)" },
];
