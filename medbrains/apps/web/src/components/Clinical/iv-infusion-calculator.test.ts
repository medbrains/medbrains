import { describe, expect, it } from "vitest";
import { computeGravityInfusion, computeWeightBasedInfusion } from "./iv-infusion-calculator";

describe("iv-infusion-calculator", () => {
  it("computes standard gravity and pump rates accurately", () => {
    const res = computeGravityInfusion({
      volumeMl: 500,
      durationMinutes: 240,
      dropFactorGttPerMl: 20,
    });
    expect(res).toEqual({ mlPerHour: 125, dropsPerMinute: 41.67 });
  });

  it("computes weight-based vasoactive infusion pump rate in mL/hr", () => {
    // Dopamine 400 mg in 250 mL (1600 mcg/mL) at 5 mcg/kg/min for 70 kg patient
    // 5 * 70 = 350 mcg/min -> 21,000 mcg/hr / 1600 mcg/mL = 13.125 -> 13.13 mL/hr
    const res = computeWeightBasedInfusion({
      doseMcgPerKgMin: 5,
      weightKg: 70,
      drugAmountMg: 400,
      bagVolumeMl: 250,
    });
    expect(res).toEqual({
      concentrationMcgPerMl: 1600,
      doseMcgPerMin: 350,
      mlPerHour: 13.13,
      highAlertWarning: null,
    });
  });

  it("flags high-alert pump rates above 100 mL/hr and rejects invalid inputs", () => {
    const fast = computeWeightBasedInfusion({
      doseMcgPerKgMin: 20,
      weightKg: 80,
      drugAmountMg: 40,
      bagVolumeMl: 50,
    });
    expect(fast?.highAlertWarning).toContain("second nurse");
    expect(
      computeGravityInfusion({ volumeMl: -10, durationMinutes: 60, dropFactorGttPerMl: 20 }),
    ).toBeNull();
    expect(
      computeWeightBasedInfusion({
        doseMcgPerKgMin: 0,
        weightKg: 70,
        drugAmountMg: 400,
        bagVolumeMl: 250,
      }),
    ).toBeNull();
  });
});
