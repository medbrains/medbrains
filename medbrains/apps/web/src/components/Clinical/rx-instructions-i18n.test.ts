import { describe, expect, it } from "vitest";
import {
  formatFrequencyLocalized,
  formatInstructionLocalized,
  RX_PRINT_LANGUAGE_OPTIONS,
} from "./rx-instructions-i18n";

describe("rx-instructions-i18n", () => {
  it("supports 9 Indian clinical languages", () => {
    expect(RX_PRINT_LANGUAGE_OPTIONS).toHaveLength(9);
  });

  it("parses structured v1 instruction JSON without leaking raw JSON", () => {
    const raw = '{"_v":1,"food_timing":"after_food","time_slots":["morning","night"]}';
    expect(formatInstructionLocalized(raw, "en")).toBe("Morning, Night · After food");
    expect(formatInstructionLocalized(raw, "hi")).toBe("सुबह, रात · खाने के बाद");
    expect(formatInstructionLocalized(raw, "ta")).toBe("காலை, இரவு · உணவுக்குப் பின்");
  });

  it("translates standard frequency codes to regional languages", () => {
    expect(formatFrequencyLocalized("BD", "hi")).toBe("BD · दिन में 2 बार");
    expect(formatFrequencyLocalized("1-0-1", "ta")).toContain("காலை");
    expect(formatFrequencyLocalized("OD", "en")).toBe("OD (Once daily)");
  });

  it("passes through custom free-text instructions cleanly", () => {
    expect(formatInstructionLocalized("Take with warm water", "hi")).toBe("Take with warm water");
    expect(formatInstructionLocalized(null, "en")).toBe("—");
  });
});
