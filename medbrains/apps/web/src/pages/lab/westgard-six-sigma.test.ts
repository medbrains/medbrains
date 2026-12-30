import { describe, expect, it } from "vitest";
import {
  computeSixSigmaMetric,
  evaluateWestgardMultirules,
  type QcPoint,
} from "./westgard-six-sigma";

const pt = (level: 1 | 2, z: number): QcPoint => ({ level, mean: 100, sd: 5, value: 100 + z * 5 });

describe("westgard-six-sigma", () => {
  it("flags R_4s across Level 1 and Level 2 and locks patient release", () => {
    const res = evaluateWestgardMultirules([pt(1, 2.2), pt(2, -2.1)]);
    expect(res.status).toBe("out_of_control");
    expect(res.triggeredRules).toContain("R_4s");
    expect(res.lockPatientRelease).toBe(true);
  });

  it("flags cross-level 2_2s same-side violation", () => {
    const res = evaluateWestgardMultirules([pt(1, 2.3), pt(2, 2.1)]);
    expect(res.triggeredRules).toContain("2_2s");
    expect(res.lockPatientRelease).toBe(true);
  });

  it("flags 1_2s as warning only without locking patient release", () => {
    const res = evaluateWestgardMultirules([pt(1, 0.2), pt(2, 2.1)]);
    expect(res.status).toBe("warning");
    expect(res.triggeredRules).toEqual(["1_2s"]);
    expect(res.lockPatientRelease).toBe(false);
  });

  it("flags 4_1s and 10x systematic drift rules", () => {
    const four = evaluateWestgardMultirules([pt(1, 1.2), pt(2, 1.3), pt(1, 1.4), pt(2, 1.1)]);
    expect(four.triggeredRules).toContain("4_1s");
    const ten = evaluateWestgardMultirules(Array.from({ length: 10 }, () => pt(1, 0.5)));
    expect(ten.triggeredRules).toContain("10x");
    expect(ten.lockPatientRelease).toBe(true);
  });

  it("computes Six Sigma quality grades accurately", () => {
    expect(computeSixSigmaMetric(10, 1, 1.5)).toEqual({ sigma: 6, grade: "world_class" });
    expect(computeSixSigmaMetric(8, 2, 2.5)).toEqual({ sigma: 2.4, grade: "unacceptable" });
  });
});
