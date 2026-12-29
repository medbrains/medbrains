import { describe, expect, it } from "vitest";
import { COUNTRY_PACKS, SPECIALTY_PACKS } from "./packs";

describe("DocTalk country & specialty packs", () => {
  it("provides all 6 synced country packs with currency and regulatory metadata", () => {
    expect(Object.keys(COUNTRY_PACKS)).toEqual(["IN", "LK", "AE", "SA", "SG", "GB"]);
    expect(COUNTRY_PACKS.IN.symbol).toBe("₹"); // world-ok: India country pack test
    expect(COUNTRY_PACKS.LK.currency).toBe("LKR");
    expect(COUNTRY_PACKS.AE.taxLabel).toBe("VAT");
  });

  it("provides Allopathy and AYUSH specialty packs with non-empty formularies", () => {
    for (const key of [
      "allopathy",
      "ayurveda",
      "siddha",
      "homeopathy",
      "unani",
      "dental",
      "pediatrics",
      "obgyn",
    ] as const) {
      expect(SPECIALTY_PACKS[key].meds.length).toBeGreaterThan(0);
      expect(SPECIALTY_PACKS[key].labs.length).toBeGreaterThan(0);
    }
  });
});
