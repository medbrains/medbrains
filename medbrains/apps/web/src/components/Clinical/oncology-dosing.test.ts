import { describe, expect, it } from "vitest";
import {
  checkAnthracyclineCumulative,
  computeCalvertCarboplatin,
  computeOncologyBsa,
} from "./oncology-dosing";

describe("oncology-dosing", () => {
  it("computes Mosteller and DuBois BSA and flags >=10% weight drift", () => {
    const bsa = computeOncologyBsa(170, 70, 80);
    expect(bsa).not.toBeNull();
    expect(bsa?.mostellerM2).toBeCloseTo(1.82, 2);
    expect(bsa?.duboisM2).toBeCloseTo(1.81, 2);
    expect(bsa?.weightDriftWarning).toContain("13%");
  });

  it("caps GFR at 125 mL/min in Calvert carboplatin calculation", () => {
    expect(computeCalvertCarboplatin(5, 80)).toEqual({ doseMg: 525, cappedGfrMlMin: 80 });
    expect(computeCalvertCarboplatin(6, 160)).toEqual({ doseMg: 900, cappedGfrMlMin: 125 });
  });

  it("enforces doxorubicin lifetime cardiotoxicity thresholds", () => {
    expect(checkAnthracyclineCumulative(300, 60)).toBe("ok");
    expect(checkAnthracyclineCumulative(400, 60)).toBe("warning");
    expect(checkAnthracyclineCumulative(500, 60)).toBe("hard_stop");
  });
});
