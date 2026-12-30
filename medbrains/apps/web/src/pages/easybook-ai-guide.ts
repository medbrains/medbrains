/**
 * Deterministic, non-diagnostic AI specialty & telehealth navigation engine
 * for standalone B2C + B2B clinic/hospital booking synced into MedBrains HIMS.
 *
 * Strictly navigation & preventive-prep guidance (never diagnosis or dosing):
 * emergency red-flag symptoms immediately direct the person to ER / 108.
 */

export type BookingChannel = "b2c" | "b2b";
export type VisitMode = "in_person" | "telehealth" | "preventive" | "lab_home";
export type SlotPeriod = "all" | "morning" | "afternoon" | "evening";

/** Structured guidance returned by the non-diagnostic booking navigator. */
export interface AiBookingSuggestion {
  isEmergency: boolean;
  suggestedDepartment: string;
  recommendedMode: VisitMode;
  summary: string;
  wellnessTips: string[];
  estimatedHealthPoints: number;
}

/** Optional B2B/B2C booking metadata serialized into HIMS appointment notes. */
export interface EasyBookOptions {
  channel: BookingChannel;
  visitMode: VisitMode;
  slotPeriod: SlotPeriod;
  organizationName: string;
  corporateOrReferralCode: string;
  abhaOrInsuranceTag: string;
  bookingForFamily: boolean;
}

/** Default state for standalone B2C/B2B EasyBook options. */
export const DEFAULT_EASYBOOK_OPTIONS: EasyBookOptions = {
  channel: "b2c",
  visitMode: "in_person",
  slotPeriod: "all",
  organizationName: "",
  corporateOrReferralCode: "",
  abhaOrInsuranceTag: "",
  bookingForFamily: false,
};

const VISIT_MODE_LABEL: Record<VisitMode, string> = {
  in_person: "In-Person OPD",
  telehealth: "Telehealth Video Consult",
  preventive: "Preventive Health Checkup",
  lab_home: "Lab Home Sample Collection",
};

const EMERGENCY_PATTERNS = [
  /\bchest\s+pain\b/i,
  /\bshort(?:ness)?\s+of\s+breath\b/i,
  /\bcan(?:'|no)?t\s+breathe\b/i,
  /\bunconscious\b/i,
  /\bstroke\b/i,
  /\bseizure\b/i,
  /\bsevere\s+bleed/i,
  /\bheart\s+attack\b/i,
  /\bpoison/i,
];

interface SpecialtyRule {
  department: string;
  pattern: RegExp;
  defaultMode: VisitMode;
  tips: string[];
}

const SPECIALTY_RULES: readonly SpecialtyRule[] = [
  {
    department: "Orthopedics",
    pattern: /\b(knee|joint|back\s*pain|fracture|spine|shoulder|ortho|sprain)\b/i,
    defaultMode: "in_person",
    tips: [
      "Bring prior X-ray, MRI films, or discharge summaries if available.",
      "Note when the pain started and which movements trigger it.",
    ],
  },
  {
    department: "Pediatrics",
    pattern: /\b(child|baby|infant|pediatric|vaccin|immuniz|toddler)\b/i,
    defaultMode: "in_person",
    tips: [
      "Carry your child's immunization card and recent weight record.",
      "Preventive childhood vaccinations earn MedBrains Health Points.",
    ],
  },
  {
    department: "Obstetrics & Gynecology",
    pattern: /\b(pregnan|maternity|antenatal|pcos|period|obg|gynec)\b/i,
    defaultMode: "in_person",
    tips: [
      "Bring prior ultrasound scans, blood group report, and current supplements.",
      "Keep your ABHA ID handy for seamless maternal record linking.",
    ],
  },
  {
    department: "Cardiology",
    pattern: /\b(bp|blood\s*pressure|ecg|echo|palpitation|cholesterol|cardio)\b/i,
    defaultMode: "in_person",
    tips: [
      "Bring your last 7 days of home BP readings and current medicine strip list.",
      "Avoid caffeine for 30 minutes before an ECG or BP check.",
    ],
  },
  {
    department: "Endocrinology & Diabetology",
    pattern: /\b(diabet|sugar|hba1c|thyroid|insulin|tsh)\b/i,
    defaultMode: "telehealth",
    tips: [
      "Keep your latest HbA1c, fasting/PP sugar log, or TSH report ready.",
      "Routine lab report reviews are fast and convenient over Telehealth Video.",
    ],
  },
  {
    department: "Ophthalmology",
    pattern: /\b(eye|vision|cataract|blur|glaucoma|specs|glasses)\b/i,
    defaultMode: "in_person",
    tips: ["Bring your current spectacles and avoid driving if pupil dilation is planned."],
  },
  {
    department: "Dermatology",
    pattern: /\b(skin|rash|acne|eczema|hair\s*fall|itch|derma)\b/i,
    defaultMode: "telehealth",
    tips: [
      "Take a clear daylight photo of the affected area before a Telehealth consult.",
      "List any creams or lotions used in the last 2 weeks.",
    ],
  },
];

const TELEHEALTH_HINT = /\b(report\s*review|follow[\s-]*up|second\s*opinion|tele|video|refill)\b/i;
const PREVENTIVE_HINT =
  /\b(checkup|check-up|preventive|annual|screening|wellness|master\s*health)\b/i;
const LAB_HOME_HINT = /\b(home\s*(?:sample|collection|lab)|blood\s*test\s*at\s*home)\b/i;

/** Returns ethical preventive & attendance Health Points estimate for a visit mode. */
export function estimateHealthPoints(mode: VisitMode, hasAbha: boolean): number {
  const base = mode === "preventive" ? 50 : 20;
  return hasAbha ? base + 15 : base;
}

/**
 * Analyzes plain-language patient intent and returns non-diagnostic navigation,
 * telehealth suitability, emergency red-flag warning, and wellness preparation tips.
 */
export function analyzePatientIntent(query: string, hasAbha = false): AiBookingSuggestion | null {
  const trimmed = query.trim();
  if (trimmed.length < 3) return null;

  if (EMERGENCY_PATTERNS.some((p) => p.test(trimmed))) {
    return {
      isEmergency: true,
      suggestedDepartment: "Emergency / Casualty",
      recommendedMode: "in_person",
      summary: "These symptoms may need urgent emergency care. Do not wait for an OPD slot.",
      wellnessTips: [
        "Go to the nearest Emergency / Casualty department or dial 108 immediately.",
        "Do not drive yourself if experiencing chest pain, dizziness, or breathing difficulty.",
      ],
      estimatedHealthPoints: 0,
    };
  }

  const rule = SPECIALTY_RULES.find((r) => r.pattern.test(trimmed));
  const department = rule?.department ?? "General Medicine";
  let mode: VisitMode = rule?.defaultMode ?? "in_person";
  if (LAB_HOME_HINT.test(trimmed)) mode = "lab_home";
  else if (PREVENTIVE_HINT.test(trimmed)) mode = "preventive";
  else if (TELEHEALTH_HINT.test(trimmed)) mode = "telehealth";

  const tips = rule?.tips ?? [
    "Carry prior prescriptions, allergy history, and recent lab reports.",
    "Link your ABHA ID at check-in for portable digital health records.",
  ];

  return {
    isEmergency: false,
    suggestedDepartment: department,
    recommendedMode: mode,
    summary: `Suggested: ${department} (${VISIT_MODE_LABEL[mode]}). Navigation & prep guidance only, not a diagnosis.`,
    wellnessTips: tips,
    estimatedHealthPoints: estimateHealthPoints(mode, hasAbha),
  };
}

/** Filters ISO/HH:MM slot start times by morning (<12), afternoon (12-16), or evening (>=17). */
export function filterSlotsByPeriod<T extends { start_time: string }>(
  slots: readonly T[],
  period: SlotPeriod,
): T[] {
  if (period === "all") return [...slots];
  return slots.filter((slot) => {
    const hour = Number.parseInt(slot.start_time.slice(0, 2), 10);
    if (Number.isNaN(hour)) return true;
    if (period === "morning") return hour < 12;
    if (period === "afternoon") return hour >= 12 && hour < 17;
    return hour >= 17;
  });
}

/** Validates a booking channel string without type assertions. */
export function parseBookingChannel(val: string): BookingChannel {
  return val === "b2b" ? "b2b" : "b2c";
}

/** Validates a visit mode string without type assertions. */
export function parseVisitMode(val: string): VisitMode {
  if (val === "telehealth" || val === "preventive" || val === "lab_home") return val;
  return "in_person";
}

/** Validates a slot time-of-day filter without type assertions. */
export function parseSlotPeriod(val: string): SlotPeriod {
  if (val === "morning" || val === "afternoon" || val === "evening") return val;
  return "all";
}

/** Packages B2C/B2B mode, visit channel, ABHA/corporate tag, and note for HIMS OPD doctors. */
export function composeStructuredBookingReason(
  options: EasyBookOptions,
  patientNote: string,
): string | undefined {
  const tags: string[] = [`Mode: ${VISIT_MODE_LABEL[options.visitMode]}`];
  if (options.channel === "b2b") {
    const org = options.organizationName.trim();
    const code = options.corporateOrReferralCode.trim();
    tags.push(org ? `B2B Org: ${org}` : "B2B Booking");
    if (code) tags.push(`Ref/Tariff: ${code}`);
  } else {
    if (options.bookingForFamily) tags.push("Booked for Family");
    if (options.abhaOrInsuranceTag.trim()) {
      tags.push(`ABHA/TPA: ${options.abhaOrInsuranceTag.trim()}`);
    }
  }
  const note = patientNote.trim();
  const joined = `[${tags.join(" | ")}]${note ? ` ${note}` : ""}`;
  return joined.trim() || undefined;
}
