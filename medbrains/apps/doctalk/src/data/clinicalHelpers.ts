/**
 * Clinical helper utilities for DocTalk: drug-allergy cross-reactivity checks,
 * starter clinical protocol templates, WhatsApp/UPI link builders, and
 * lightweight transcript clinical extraction drafts.
 */

const ALLERGY_CLASSES: Record<string, string[]> = {
  penicillin: ["penicillin", "amoxicillin", "ampicillin", "augmentin", "piperacillin"],
  sulfa: ["sulfa", "sulfamethoxazole", "cotrimoxazole", "bactrim"],
  nsaid: ["nsaid", "ibuprofen", "diclofenac", "naproxen", "aspirin", "aceclofenac"],
  cephalosporin: ["cefixime", "ceftriaxone", "cefuroxime", "cephalexin"],
};

/** Checks whether a selected drug conflicts with any recorded patient allergy. */
export function detectAllergyClash(drugName: string, allergies: string[]): string | null {
  const lowerDrug = drugName.toLowerCase();
  for (const rawAllergy of allergies) {
    const allergy = rawAllergy.trim().toLowerCase();
    if (!allergy || allergy === "nkda") continue;
    if (lowerDrug.includes(allergy)) return rawAllergy;
    for (const [cls, members] of Object.entries(ALLERGY_CLASSES)) {
      if (allergy.includes(cls) && members.some((m) => lowerDrug.includes(m))) {
        return `${rawAllergy} (${cls} cross-reactivity)`;
      }
    }
  }
  return null;
}

export interface ExtractedClinicalDraft {
  vitals: string;
  assessment: string;
  plan: string;
  suggestedMeds: string[];
  suggestedLabs: string[];
}

export interface ClinicalTemplate {
  id: string;
  label: string;
  vitals: string;
  assessment: string;
  plan: string;
  meds: string[];
  labs: string[];
  followUp: string;
}

export const CLINICAL_TEMPLATES: ClinicalTemplate[] = [
  {
    id: "viral-uri",
    label: "Viral Fever / URI",
    vitals: "Temp 100.2°F · SpO2 98% · BP 120/78",
    assessment: "Acute viral upper respiratory infection [J06.9]",
    plan: "Warm saline gargles BD, hydrate well, review in 3 days if fever persists.",
    meds: ["Tab. Paracetamol 650mg (WHO INN)", "Tab. Cetirizine 10mg"],
    labs: ["CBC with Differential"],
    followUp: "3 Days",
  },
  {
    id: "dm-review",
    label: "Diabetes HbA1c Review",
    vitals: "BP 128/82 · Fasting Glucose 118 mg/dL · HbA1c 7.1%",
    assessment: "Type 2 Diabetes Mellitus without complications [E11.9]",
    plan: "Continue Metformin after meals, 30 min daily walk, repeat HbA1c in 3 months.",
    meds: ["Tab. Metformin 500mg (WHO INN)", "Tab. Methylcobalamin 1500mcg"],
    labs: ["HbA1c + Fasting Glucose", "Fasting Lipid Profile"],
    followUp: "3 Months",
  },
  {
    id: "htn-review",
    label: "Hypertension Check",
    vitals: "BP 134/86 · Pulse 76 bpm · SpO2 99%",
    assessment: "Essential primary hypertension — stable [I10]",
    plan: "Low-salt diet (<5g/day), home BP log twice weekly, review in 1 month.",
    meds: ["Tab. Methylcobalamin 1500mcg"],
    labs: ["Fasting Lipid Profile"],
    followUp: "1 Month",
  },
  {
    id: "gastritis",
    label: "Acute Gastritis / GERD",
    vitals: "BP 118/76 · Afebrile · Abdomen soft, mild epigastric tenderness",
    assessment: "Acute gastritis / acid peptic disease [K29.7]",
    plan: "Avoid spicy/oily food & late dinners; elevate head end; review in 7 days.",
    meds: ["Tab. Paracetamol 650mg (WHO INN)"],
    labs: [],
    followUp: "7 Days",
  },
  {
    id: "ayush-wellness",
    label: "Ayurveda / Siddha Wellness",
    vitals: "Vitals stable · Agni / Naadi recorded",
    assessment: "Preventive lifestyle & immunity support [AYUSH]",
    plan: "Warm water intake, seasonal Pathiyam / Ahara guidance, review in 15 days.",
    meds: ["Triphala Choornam", "Nilavembu Kudineer Chooranam (Siddha)"],
    labs: [],
    followUp: "15 Days",
  },
];

/** Builds a clean WhatsApp click-to-chat URL with normalized mobile digits. */
export function buildWhatsAppUrl(
  rawPhone: string,
  message: string,
  defaultDialCode = "91",
): string {
  const digits = rawPhone.replace(/\D/g, "");
  const normalized = digits.length === 10 ? `${defaultDialCode}${digits}` : digits;
  const target = normalized ? `https://wa.me/${normalized}` : "https://wa.me/";
  return `${target}?text=${encodeURIComponent(message)}`;
}

/** Builds a standard NPCI UPI deep-link URI for instant QR code scanning. */
export function buildUpiUri(
  upiId: string,
  clinicName: string,
  amount: number,
  note: string,
): string {
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: clinicName.trim().slice(0, 40),
    am: amount.toFixed(2),
    cu: "INR", // world-ok: NPCI UPI is an India-only payment rail
    tn: note.trim().slice(0, 40),
  });
  return `upi://pay?${params.toString()}`;
}

/**
 * Extracts only explicitly stated vitals and conservative keyword hints from a transcript.
 * Never fabricates default vitals, diagnoses, or prescriptions when unmatched.
 */
export function extractClinicalFromTranscript(transcript: string): ExtractedClinicalDraft {
  const lower = transcript.toLowerCase();
  const spo2 = transcript.match(/spo2[^0-9]*([0-9]{2,3}\s*%)/i)?.[1];
  const bp = transcript.match(/bp[^0-9]*([0-9]{2,3}\/[0-9]{2,3})/i)?.[1];
  const temp = transcript.match(/([0-9]{2,3}(?:\.[0-9])?\s*°?\s*f)/i)?.[1];
  const vitalParts: string[] = [];
  if (temp) vitalParts.push(`Temp ${temp}`);
  if (spo2) vitalParts.push(`SpO2 ${spo2}`);
  if (bp) vitalParts.push(`BP ${bp}`);
  const vitals = vitalParts.join(" · ");

  if (/\b(hba1c|metformin|diabetes|diabetic|glucose|fasting sugar)\b/.test(lower)) {
    return {
      vitals,
      assessment: "Type 2 Diabetes Mellitus follow-up [E11.9] (verify clinically).",
      plan: "Review glycemic trend, renal function, and medication adherence.",
      suggestedMeds: ["Tab. Metformin 500mg (WHO INN)", "Tab. Methylcobalamin 1500mcg"],
      suggestedLabs: ["HbA1c + Fasting Glucose", "Fasting Lipid Profile"],
    };
  }
  if (
    /\b(cough|cold|sore throat|rhinitis|nasal congestion|viral uri|urti|runny nose)\b/.test(lower)
  ) {
    return {
      vitals,
      assessment:
        "Possible acute viral upper respiratory infection [J06.9] (verify; screen red flags).",
      plan: "Confirm red flags absent, hydrate well, symptomatic relief, review if worsening.",
      suggestedMeds: ["Tab. Paracetamol 650mg (WHO INN)", "Tab. Cetirizine 10mg"],
      suggestedLabs: ["CBC with Differential", "CRP (C-Reactive Protein)"],
    };
  }
  return {
    vitals,
    assessment: "",
    plan: "",
    suggestedMeds: [],
    suggestedLabs: [],
  };
}
