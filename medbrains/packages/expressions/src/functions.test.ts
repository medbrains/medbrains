import { describe, expect, it } from "vitest";
import { FUNCTION_REGISTRY } from "./functions";

const call = (name: string, ...args: unknown[]) => FUNCTION_REGISTRY.get(name)?.fn(...args);

describe("GFR (CKD-EPI 2021)", () => {
  it("matches known answers computed from the published equation", () => {
    expect(call("GFR", 1.0, 50, false)).toBeCloseTo(91.69, 1);
    expect(call("GFR", 2.0, 70, false)).toBeCloseTo(35.24, 1);
    expect(call("GFR", 0.6, 40, true)).toBeCloseTo(116.3, 1);
    expect(call("GFR", 0.7, 30, true)).toBeCloseTo(119.24, 1);
  });

  it("is not computable, rather than 0, on missing or invalid input", () => {
    expect(call("GFR", undefined, 50, false)).toBeNull();
    expect(call("GFR", 0, 50, false)).toBeNull();
    expect(call("GFR", 1.0, 12, false)).toBeNull();
  });
});

describe("BSA and BMI", () => {
  it("compute Mosteller BSA and BMI", () => {
    expect(call("BSA", 70, 170)).toBeCloseTo(1.818, 3);
    expect(call("BMI", 70, 175)).toBeCloseTo(22.86, 2);
  });

  it("are not computable, rather than 0, on missing input", () => {
    expect(call("BSA", 0, 170)).toBeNull();
    expect(call("BMI", 70, undefined)).toBeNull();
  });
});
