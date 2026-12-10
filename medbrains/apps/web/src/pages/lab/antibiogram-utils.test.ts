import { describe, expect, it } from "vitest";
import {
  buildAntibiogramMatrix,
  CLSI_M39_MIN_ISOLATES,
  type CultureIsolateRow,
  computeCumulativeAntibiogram,
} from "./antibiogram-utils";

describe("CLSI M39 cumulative antibiogram (MB-263)", () => {
  it("deduplicates repeat isolates per patient per organism using earliest collection", () => {
    const rows: CultureIsolateRow[] = [
      {
        patientId: "P1",
        organism: "Escherichia coli",
        antibiotic: "Meropenem",
        interpretation: "susceptible",
        collectedAtEpochSecs: 100,
      },
      {
        patientId: "P1",
        organism: "Escherichia coli",
        antibiotic: "Meropenem",
        interpretation: "resistant",
        collectedAtEpochSecs: 200,
      },
      {
        patientId: "P2",
        organism: "Escherichia coli",
        antibiotic: "Meropenem",
        interpretation: "resistant",
        collectedAtEpochSecs: 150,
      },
    ];
    const cells = computeCumulativeAntibiogram(rows);
    expect(cells).toHaveLength(1);
    expect(cells[0]?.testedCount).toBe(2);
    expect(cells[0]?.susceptiblePct).toBe(50);
    expect(cells[0]?.lowConfidenceClsiM39).toBe(true);
  });

  it("clears lowConfidenceClsiM39 at 30 unique first isolates and pivots matrix", () => {
    const rows: CultureIsolateRow[] = Array.from({ length: CLSI_M39_MIN_ISOLATES }, (_, i) => ({
      patientId: `P${i}`,
      organism: "Staphylococcus aureus",
      antibiotic: "Vancomycin",
      interpretation: i < 27 ? "susceptible" : "resistant",
      collectedAtEpochSecs: 1000 + i,
    }));
    const cells = computeCumulativeAntibiogram(rows);
    expect(cells[0]?.lowConfidenceClsiM39).toBe(false);
    expect(cells[0]?.susceptiblePct).toBe(90);

    const matrix = buildAntibiogramMatrix(cells);
    expect(matrix.organisms).toEqual(["Staphylococcus aureus"]);
    expect(matrix.antibiotics).toEqual(["Vancomycin"]);
    expect(matrix.lowConfidenceCells).toBe(0);
  });
});
