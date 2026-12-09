import type { CreateVitalRequest, HeightUnit, WeightUnit } from "@medbrains/types";
import type { BadgeTone } from "@/components/ui";
import { heightToCm, weightToKg } from "@/lib/vital-units";

export type VitalValues = Record<string, number | undefined>;

/** Builds the backend vital-signs payload, converting imperial display units to metric. */
export function buildVitalRequest(
  nextValues: VitalValues,
  nextNotes: string,
  weightUnit: WeightUnit,
  heightUnit: HeightUnit,
): CreateVitalRequest {
  const req: CreateVitalRequest = {};
  if (nextValues.temperature !== undefined) req.temperature = nextValues.temperature;
  if (nextValues.pulse !== undefined) req.pulse = nextValues.pulse;
  if (nextValues.systolic_bp !== undefined) req.systolic_bp = nextValues.systolic_bp;
  if (nextValues.diastolic_bp !== undefined) req.diastolic_bp = nextValues.diastolic_bp;
  if (nextValues.respiratory_rate !== undefined) req.respiratory_rate = nextValues.respiratory_rate;
  if (nextValues.spo2 !== undefined) req.spo2 = nextValues.spo2;
  if (nextValues.weight !== undefined) {
    req.weight_kg = Math.round(weightToKg(nextValues.weight, weightUnit) * 1000) / 1000;
  }
  if (nextValues.height !== undefined) {
    req.height_cm = Math.round(heightToCm(nextValues.height, heightUnit) * 10) / 10;
  }
  if (nextValues.head_circumference !== undefined) {
    req.head_circumference_cm = Math.round(nextValues.head_circumference * 10) / 10;
  }
  if (nextNotes.trim()) req.notes = nextNotes.trim();
  return req;
}

/** Normal adult baseline vitals for 1-click fill (staff then adjust only abnormal readings). */
export function normalBaselineVitals(tempUnit: "F" | "C"): VitalValues {
  return {
    systolic_bp: 120,
    diastolic_bp: 80,
    pulse: 76,
    temperature: tempUnit === "F" ? 98.6 : 37.0,
    spo2: 99,
    respiratory_rate: 16,
  };
}

/** Converts a temperature reading into the hospital's configured display unit (°F or °C). */
function toDisplayTemp(val: number, tempUnit: "F" | "C"): number {
  if (tempUnit === "F" && val >= 30 && val <= 45) {
    return Math.round(((val * 9) / 5 + 32) * 10) / 10;
  }
  if (tempUnit === "C" && val > 45 && val <= 115) {
    return Math.round((((val - 32) * 5) / 9) * 10) / 10;
  }
  return Math.round(val * 10) / 10;
}

const LABELED_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:hr|pulse|p)\s*[:=]?\s*(\d{2,3})\b/i, "pulse"],
  [/\b(?:spo2|o2|sat)\s*[:=]?\s*(\d{2,3})\b/i, "spo2"],
  [/\b(?:rr|resp)\s*[:=]?\s*(\d{1,2})\b/i, "respiratory_rate"],
  [/\b(?:wt|weight)\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)\b/i, "weight"],
  [/\b(?:ht|height)\s*[:=]?\s*(\d{2,3}(?:\.\d+)?)\b/i, "height"],
];

/**
 * Instant offline quick-entry parser supporting:
 * - Labeled syntax: `bp 130/80 hr 88 temp 101.2 spo2 97 rr 18 wt 68`
 * - Positional shorthand: `120/80 76 98.6 99 16` (BP, Pulse, Temp, SpO2, RR)
 */
export function parseQuickVitals(input: string, tempUnit: "F" | "C"): VitalValues {
  const text = input.trim();
  if (!text) return {};
  const out: VitalValues = {};
  const bpMatch = text.match(/\b(\d{2,3})\s*\/\s*(\d{2,3})\b/);
  if (bpMatch) {
    out.systolic_bp = Number(bpMatch[1]);
    out.diastolic_bp = Number(bpMatch[2]);
  }
  let matchedLabeled = false;
  for (const [re, key] of LABELED_PATTERNS) {
    const m = text.match(re);
    if (m) {
      out[key] = Number(m[1]);
      matchedLabeled = true;
    }
  }
  const tempMatch = text.match(/\b(?:temp|t|fever)\s*[:=]?\s*(\d{2,3}(?:\.\d+)?)\b/i);
  if (tempMatch) {
    out.temperature = toDisplayTemp(Number(tempMatch[1]), tempUnit);
    matchedLabeled = true;
  }
  if (!matchedLabeled && bpMatch) {
    const rest = text
      .replace(bpMatch[0], " ")
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter(Number.isFinite);
    const order = ["pulse", "temperature", "spo2", "respiratory_rate"] as const;
    rest.slice(0, 4).forEach((val, idx) => {
      const k = order[idx];
      if (!k) return;
      out[k] = k === "temperature" ? toDisplayTemp(val, tempUnit) : val;
    });
  }
  return out;
}

/** NEWS2 respiratory-rate subscore (0..3). */
function rrPoints(rr: number): number {
  if (rr <= 8 || rr >= 25) return 3;
  if (rr >= 21) return 2;
  if (rr <= 11) return 1;
  return 0;
}

/** NEWS2 SpO2 (Scale 1) subscore (0..3). */
function spo2Points(spo2: number): number {
  if (spo2 <= 91) return 3;
  if (spo2 <= 93) return 2;
  if (spo2 <= 95) return 1;
  return 0;
}

/** NEWS2 systolic BP subscore (0..3). */
function sbpPoints(sbp: number): number {
  if (sbp <= 90 || sbp >= 220) return 3;
  if (sbp <= 100) return 2;
  if (sbp <= 110) return 1;
  return 0;
}

/** NEWS2 pulse subscore (0..3). */
function pulsePoints(hr: number): number {
  if (hr <= 40 || hr >= 131) return 3;
  if (hr >= 111) return 2;
  if (hr <= 50 || hr >= 91) return 1;
  return 0;
}

/** NEWS2 temperature subscore (0..3), normalized to °C. */
function tempPoints(temp: number, unit: "F" | "C"): number {
  const c = unit === "F" ? ((temp - 32) * 5) / 9 : temp;
  if (c <= 35.0) return 3;
  if (c >= 39.1) return 2;
  if (c <= 36.0 || c >= 38.1) return 1;
  return 0;
}

/** Computes live NEWS2 early-warning score from whatever vitals have been entered. */
export function computeNews2(
  values: VitalValues,
  tempUnit: "F" | "C",
): { score: number; label: string; tone: BadgeTone } | null {
  const parts: number[] = [];
  if (values.respiratory_rate !== undefined) parts.push(rrPoints(values.respiratory_rate));
  if (values.spo2 !== undefined) parts.push(spo2Points(values.spo2));
  if (values.systolic_bp !== undefined) parts.push(sbpPoints(values.systolic_bp));
  if (values.pulse !== undefined) parts.push(pulsePoints(values.pulse));
  if (values.temperature !== undefined) parts.push(tempPoints(values.temperature, tempUnit));
  if (parts.length === 0) return null;
  const score = parts.reduce((a, b) => a + b, 0);
  const hasThree = parts.some((p) => p === 3);
  if (score >= 7) return { score, label: `NEWS2 ${score} · Emergency`, tone: "danger" };
  if (score >= 5 || hasThree) return { score, label: `NEWS2 ${score} · Urgent`, tone: "warning" };
  return { score, label: `NEWS2 ${score} · Routine`, tone: "success" };
}
