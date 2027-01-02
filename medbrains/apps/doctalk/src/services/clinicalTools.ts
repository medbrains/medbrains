/**
 * Deterministic local clinical tools for DocTalk: patient history retrieval,
 * vital-sign clinical scoring in code, and cited clinic guideline search.
 */
import type { CaseSheetRecord, LabOrder, PharmacyOrder, VisitItem } from "../store/clinicTypes";

export interface ClinicalScoreItem {
  name: string;
  value: string;
  note: string;
  severity: "normal" | "caution" | "high";
}

export interface GuidelineCitation {
  id: string;
  title: string;
  source: string;
  summary: string;
}

export interface PatientHistoryBundle {
  patient: string;
  ageSex: string;
  allergies: string[];
  recentVisits: Array<{ date: string; complaint: string; status: string }>;
  latestVitals: string;
  activeMeds: string[];
  recentLabs: string[];
}

export interface ClinicRecordsInput {
  patient: string;
  visits: readonly VisitItem[];
  caseSheets: readonly CaseSheetRecord[];
  labs: readonly LabOrder[];
  pharmacy: readonly PharmacyOrder[];
}

interface GuidelineEntry extends GuidelineCitation {
  keywords: readonly string[];
}

const CLINIC_GUIDELINES: readonly GuidelineEntry[] = [
  {
    id: "icmr-htn-2020",
    title: "Standard Treatment Workflow: Hypertension",
    source: "ICMR STW 2020 · Primary Care",
    summary:
      "Confirm BP >= 140/90 mmHg across two readings; screen renal function & ECG before starting CCB/ACEi.",
    keywords: ["bp", "hypertension", "htn", "systolic", "diastolic", "amlodipine", "telmisartan"],
  },
  {
    id: "icmr-dm-2020",
    title: "Standard Treatment Workflow: Type 2 Diabetes",
    source: "ICMR STW 2020 · Outpatient",
    summary:
      "Review HbA1c, fasting/PP glucose, foot exam, and eGFR/urine ACR annually; metformin first-line if eGFR >= 30.",
    keywords: ["diabetes", "dm", "sugar", "hba1c", "glucose", "metformin", "insulin"],
  },
  {
    id: "icmr-cap-2019",
    title: "Community-Acquired Pneumonia & Fever Triage",
    source: "ICMR / IDSA Outpatient CAP Guidance",
    summary:
      "Calculate CURB-65/qSOFA and check SpO2; SpO2 < 94% or RR >= 22 warrants urgent escalation or admission.",
    keywords: ["fever", "cough", "pneumonia", "breath", "spo2", "chest", "respiratory", "sepsis"],
  },
  {
    id: "mohfw-tele-2020",
    title: "Telemedicine Practice Guidelines (India)",
    source: "MoHFW / BoG-MCI 2020",
    summary:
      "Verify patient identity, allergies, and red-flag vitals; Schedule X drugs cannot be prescribed via teleconsult.",
    keywords: ["teleconsult", "video", "follow-up", "review", "opd"],
  },
];

/** Extracts numeric vital signs from a free-text vitals string. */
function parseVitals(vitals: string): {
  sbp?: number;
  dbp?: number;
  spo2?: number;
  rr?: number;
  tempC?: number;
} {
  const bpMatch = /(\d{2,3})\s*\/\s*(\d{2,3})/.exec(vitals);
  const spo2Match = /spo2[:\s]*(\d{2,3})/i.exec(vitals);
  const rrMatch = /\brr[:\s]*(\d{1,2})/i.exec(vitals);
  const tempFMatch = /(\d{2,3}(?:\.\d+)?)\s*°?\s*F\b/i.exec(vitals);
  const tempCMatch = /(\d{2}(?:\.\d+)?)\s*°?\s*C\b/i.exec(vitals);
  const tempC = tempCMatch
    ? Number(tempCMatch[1])
    : tempFMatch
      ? ((Number(tempFMatch[1]) - 32) * 5) / 9
      : undefined;
  return {
    sbp: bpMatch ? Number(bpMatch[1]) : undefined,
    dbp: bpMatch ? Number(bpMatch[2]) : undefined,
    spo2: spo2Match ? Number(spo2Match[1]) : undefined,
    rr: rrMatch ? Number(rrMatch[1]) : undefined,
    tempC,
  };
}

/** Pulls structured patient history from local clinic records without external network calls. */
export function getPatientHistoryTool(input: ClinicRecordsInput): PatientHistoryBundle {
  const visits = input.visits.filter((v) => v.patient === input.patient);
  const sheets = input.caseSheets.filter((cs) => cs.patient.startsWith(input.patient));
  const labs = input.labs.filter((l) => l.patient === input.patient);
  const meds = input.pharmacy.filter((p) => p.patient === input.patient).flatMap((p) => p.meds);
  const sheetMeds = sheets.flatMap((s) => s.meds);
  return {
    patient: input.patient,
    ageSex: visits[0]?.ageSex ?? "Unknown",
    allergies: Array.from(
      new Set([...visits.flatMap((v) => v.allergies), ...sheets.flatMap((s) => s.allergies)]),
    ),
    recentVisits: visits
      .slice(0, 5)
      .map((v) => ({ date: v.token, complaint: v.complaint, status: v.status })),
    latestVitals: sheets[0]?.vitals ?? "Not recorded",
    activeMeds: Array.from(new Set([...sheetMeds, ...meds])).slice(0, 8),
    recentLabs: labs
      .slice(0, 5)
      .map((l) => `${l.tests.join(", ")} (${l.status}${l.resultNote ? `: ${l.resultNote}` : ""})`),
  };
}

/** Computes deterministic clinical scores and vital red flags in code (never via LLM math). */
export function calculateClinicalScoresTool(vitals: string): ClinicalScoreItem[] {
  const parsed = parseVitals(vitals);
  const scores: ClinicalScoreItem[] = [];
  if (parsed.sbp !== undefined && parsed.dbp !== undefined) {
    const high = parsed.sbp >= 140 || parsed.dbp >= 90;
    const elevated = !high && (parsed.sbp >= 130 || parsed.dbp >= 80);
    scores.push({
      name: "BP Classification (ICMR)",
      value: `${parsed.sbp}/${parsed.dbp} mmHg`,
      note: high
        ? "Stage 2 / Elevated (>=140/90)"
        : elevated
          ? "Stage 1 (130-139/80-89)"
          : "Within normal range",
      severity: high ? "high" : elevated ? "caution" : "normal",
    });
  }
  if (parsed.spo2 !== undefined) {
    const low = parsed.spo2 < 94;
    scores.push({
      name: "Oxygenation (SpO2)",
      value: `${parsed.spo2}%`,
      note: low ? "Hypoxemia flag (<94%) — evaluate urgently" : "Adequate on room air",
      severity: low ? "high" : "normal",
    });
  }
  if (parsed.sbp !== undefined || parsed.rr !== undefined) {
    const qsofa =
      (parsed.sbp !== undefined && parsed.sbp <= 100 ? 1 : 0) +
      (parsed.rr !== undefined && parsed.rr >= 22 ? 1 : 0);
    scores.push({
      name: "qSOFA (recorded vitals)",
      value: `${qsofa}/2`,
      note:
        qsofa >= 2
          ? "High sepsis screen — immediate doctor review"
          : "No qSOFA red flag from BP/RR",
      severity: qsofa >= 2 ? "high" : "normal",
    });
  }
  if (parsed.tempC !== undefined && parsed.tempC >= 38) {
    scores.push({
      name: "Fever Screen",
      value: `${parsed.tempC.toFixed(1)} °C`,
      note: "Febrile (>=38.0 °C)",
      severity: "caution",
    });
  }
  return scores;
}

/** Searches local clinic SOPs and Indian clinical guidelines and returns cited matches. */
export function searchClinicGuidelinesTool(query: string): GuidelineCitation[] {
  const lower = query.toLowerCase();
  const hits = CLINIC_GUIDELINES.filter((g) => g.keywords.some((kw) => lower.includes(kw)));
  const selected = hits.length > 0 ? hits : CLINIC_GUIDELINES.slice(3, 4);
  return selected
    .slice(0, 3)
    .map(({ id, title, source, summary }) => ({ id, title, source, summary }));
}
