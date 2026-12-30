import { describe, expect, it } from "vitest";
import { computeNews2, normalBaselineVitals, parseQuickVitals } from "./vitals-quick-parse";

describe("vitals quick-entry parser and NEWS2 scoring", () => {
  it("parses positional shorthand in hospital unit", () => {
    const out = parseQuickVitals("120/80 76 98.6 99 16", "F");
    expect(out).toEqual({
      systolic_bp: 120,
      diastolic_bp: 80,
      pulse: 76,
      temperature: 98.6,
      spo2: 99,
      respiratory_rate: 16,
    });
  });

  it("parses labeled clinical shorthand and converts C to F automatically", () => {
    const out = parseQuickVitals("bp 130/84 hr 92 temp 38.5 spo2 96 wt 68", "F");
    expect(out.systolic_bp).toBe(130);
    expect(out.diastolic_bp).toBe(84);
    expect(out.pulse).toBe(92);
    expect(out.temperature).toBe(101.3);
    expect(out.spo2).toBe(96);
    expect(out.weight).toBe(68);
  });

  it("computes routine and emergency NEWS2 scores accurately", () => {
    const routine = computeNews2(normalBaselineVitals("F"), "F");
    expect(routine?.score).toBe(0);
    expect(routine?.tone).toBe("success");

    const critical = computeNews2(
      { systolic_bp: 85, pulse: 136, spo2: 89, respiratory_rate: 28, temperature: 103 },
      "F",
    );
    expect(critical?.tone).toBe("danger");
    expect((critical?.score ?? 0) >= 7).toBe(true);
  });
});
