import { describe, expect, it } from "vitest";
import {
  ANTIBIOGRAM_PRINT,
  CLINICAL_CHART_INKS,
  getLabPrintFlagSpec,
  getNews2PrintBand,
  getRadsPrintSpec,
  ISO_6710_TUBES,
  WESTGARD_QC_PRINT,
} from "./clinicalPrintPalette";

describe("clinicalPrintPalette", () => {
  it("resolves lab flags with distinct High (red) vs Low (blue) inks and symbols", () => {
    expect(getLabPrintFlagSpec("high")).toMatchObject({ ink: "#B42828", symbol: "H ↑" });
    expect(getLabPrintFlagSpec("low")).toMatchObject({ ink: "#1E63B8", symbol: "L ↓" });
    expect(getLabPrintFlagSpec("CRITICAL_HIGH")).toMatchObject({
      ink: "#C8102E",
      symbol: "CRIT ↑",
    });
    expect(getLabPrintFlagSpec(null)).toMatchObject({ ink: "#111827", symbol: "" });
    expect(getLabPrintFlagSpec("unknown")).toMatchObject({ label: "Normal" });
  });

  it("maps NEWS2 bands (0-3), RADS categories (0-6), tubes, QC, and antibiogram tokens", () => {
    expect(getNews2PrintBand(0).fill).toBe("#FFFFFF");
    expect(getNews2PrintBand(1).fill).toBe("#FEF9C3");
    expect(getNews2PrintBand(2).fill).toBe("#FFEDD5");
    expect(getNews2PrintBand(9).fill).toBe("#FEE2E2");

    expect(getRadsPrintSpec(-1).symbol).toBe("CAT 0");
    expect(getRadsPrintSpec(2).ink).toBe("#166534");
    expect(getRadsPrintSpec(5).border).toBe("#C8102E");

    expect(ISO_6710_TUBES.edta.border).toBe("#7C3AED");
    expect(WESTGARD_QC_PRINT.sd3).toBe("#C8102E");
    expect(ANTIBIOGRAM_PRINT.R.symbol).toBe("R");
    expect(CLINICAL_CHART_INKS.ecgGrid.trace).toBe("#000000");
  });
});
