/**
 * Oncology BSA (Mosteller / DuBois) & Carboplatin Calvert dose calculator (`MB-284`).
 *
 * Also flags >10% body-weight drift since prior cycle and anthracycline lifetime
 * cumulative cardiotoxicity thresholds (doxorubicin 450 mg/m² warning / 550 mg/m² hard stop).
 */

export interface BsaResult {
  mostellerM2: number;
  duboisM2: number;
  cappedM2: number;
  weightDriftWarning: string | null;
}

export interface CalvertResult {
  doseMg: number;
  cappedGfrMlMin: number;
}

/** Rounds to two decimal places. */
function roundTwo(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Computes Mosteller & DuBois BSA in m² and checks for >10% weight drift vs prior cycle. */
export function computeOncologyBsa(
  heightCm: number,
  weightKg: number,
  priorCycleWeightKg?: number | null,
): BsaResult | null {
  if (!Number.isFinite(heightCm) || !Number.isFinite(weightKg) || heightCm <= 0 || weightKg <= 0) {
    return null;
  }
  const mostellerM2 = roundTwo(Math.sqrt((heightCm * weightKg) / 3600));
  const duboisM2 = roundTwo(0.007184 * heightCm ** 0.725 * weightKg ** 0.425);
  const cappedM2 = Math.min(mostellerM2, 2.0);

  let weightDriftWarning: string | null = null;
  if (priorCycleWeightKg && priorCycleWeightKg > 0) {
    const pct = Math.abs(weightKg - priorCycleWeightKg) / priorCycleWeightKg;
    if (pct >= 0.1) {
      weightDriftWarning = `Body weight changed by ${Math.round(pct * 100)}% since prior cycle — verify oncology dose recalculation.`;
    }
  }
  return { mostellerM2, duboisM2, cappedM2, weightDriftWarning };
}

/**
 * Computes Carboplatin dose in mg using the Calvert formula: `AUC × (GFR + 25)`.
 * Caps GFR at 125 mL/min per FDA/NCCN carboplatin safety guidance.
 */
export function computeCalvertCarboplatin(
  targetAuc: number,
  gfrMlMin: number,
): CalvertResult | null {
  if (!Number.isFinite(targetAuc) || !Number.isFinite(gfrMlMin) || targetAuc <= 0 || gfrMlMin < 0) {
    return null;
  }
  const cappedGfrMlMin = Math.min(gfrMlMin, 125);
  return {
    doseMg: Math.round(targetAuc * (cappedGfrMlMin + 25)),
    cappedGfrMlMin: roundTwo(cappedGfrMlMin),
  };
}

/** Checks cumulative lifetime doxorubicin-equivalent exposure against cardiotoxicity bounds. */
export function checkAnthracyclineCumulative(
  priorCumulativeMgPerM2: number,
  plannedDoseMgPerM2: number,
): "ok" | "warning" | "hard_stop" {
  const projected = priorCumulativeMgPerM2 + plannedDoseMgPerM2;
  if (projected >= 550) return "hard_stop";
  if (projected >= 450) return "warning";
  return "ok";
}
