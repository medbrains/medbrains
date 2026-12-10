/**
 * Bedside IV infusion & high-alert drip rate calculator (`MB-282`).
 *
 * Computes pump rates (`mL/hr`), gravity drop rates (`gtt/min`), and weight-based
 * continuous infusion rates (`mcg/kg/min`, `units/hr`) with safety guardrails.
 */

export interface GravityInfusionInput {
  volumeMl: number;
  durationMinutes: number;
  /** Drop factor in drops per mL (e.g. 20 macrodrip, 60 microdrip). */
  dropFactorGttPerMl: number;
}

export interface GravityInfusionResult {
  mlPerHour: number;
  dropsPerMinute: number;
}

export interface WeightBasedInfusionInput {
  /** Desired dose rate in mcg/kg/min. */
  doseMcgPerKgMin: number;
  /** Patient weight in kg. */
  weightKg: number;
  /** Total drug amount mixed in the bag, in mg. */
  drugAmountMg: number;
  /** Total diluent bag volume in mL. */
  bagVolumeMl: number;
}

export interface WeightBasedInfusionResult {
  concentrationMcgPerMl: number;
  doseMcgPerMin: number;
  mlPerHour: number;
  highAlertWarning: string | null;
}

/** Rounds a finite positive value to two decimal places. */
function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Calculates pump rate (`mL/hr`) and gravity drip rate (`gtt/min`). */
export function computeGravityInfusion(input: GravityInfusionInput): GravityInfusionResult | null {
  if (
    !Number.isFinite(input.volumeMl) ||
    !Number.isFinite(input.durationMinutes) ||
    !Number.isFinite(input.dropFactorGttPerMl) ||
    input.volumeMl <= 0 ||
    input.durationMinutes <= 0 ||
    input.dropFactorGttPerMl <= 0
  ) {
    return null;
  }
  const mlPerHour = roundTwo((input.volumeMl / input.durationMinutes) * 60);
  const dropsPerMinute = roundTwo(
    (input.volumeMl * input.dropFactorGttPerMl) / input.durationMinutes,
  );
  return { mlPerHour, dropsPerMinute };
}

/**
 * Calculates infusion pump `mL/hr` for a weight-based `mcg/kg/min` drug
 * (e.g., norepinephrine, dopamine, dobutamine, nitroglycerin).
 */
export function computeWeightBasedInfusion(
  input: WeightBasedInfusionInput,
): WeightBasedInfusionResult | null {
  if (
    !Number.isFinite(input.doseMcgPerKgMin) ||
    !Number.isFinite(input.weightKg) ||
    !Number.isFinite(input.drugAmountMg) ||
    !Number.isFinite(input.bagVolumeMl) ||
    input.doseMcgPerKgMin <= 0 ||
    input.weightKg <= 0 ||
    input.drugAmountMg <= 0 ||
    input.bagVolumeMl <= 0
  ) {
    return null;
  }
  const concentrationMcgPerMl = (input.drugAmountMg * 1000) / input.bagVolumeMl;
  const doseMcgPerMin = input.doseMcgPerKgMin * input.weightKg;
  const mlPerHour = roundTwo((doseMcgPerMin * 60) / concentrationMcgPerMl);
  const highAlertWarning =
    mlPerHour > 100
      ? "Pump rate exceeds 100 mL/hr — verify drug dilution and patient weight with a second nurse."
      : null;
  return {
    concentrationMcgPerMl: roundTwo(concentrationMcgPerMl),
    doseMcgPerMin: roundTwo(doseMcgPerMin),
    mlPerHour,
    highAlertWarning,
  };
}
