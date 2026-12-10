import { describe, expect, it } from "vitest";
import {
  buildLeveyJenningsZSeries,
  buildRejectionPareto,
  computePercentile,
  computeTatSummary,
  evaluateAnalyteSixSigma,
} from "./lab-analytics.utils";

describe("Lab Analytics Suite helpers (MB-265)", () => {
  it("computes TAT P50, P90, and overall SLA percentage", () => {
    expect(computePercentile([30, 60, 90, 120, 180], 50)).toBe(90);
    expect(computePercentile([30, 60, 90, 120, 180], 90)).toBe(156);

    const summary = computeTatSummary([
      {
        test_name: "CBC",
        total_orders: 100,
        avg_tat_minutes: 45,
        p95_tat_minutes: 75,
        within_sla: 95,
      },
      {
        test_name: "Troponin-I",
        total_orders: 50,
        avg_tat_minutes: 30,
        p95_tat_minutes: 50,
        within_sla: 46,
      },
    ]);
    expect(summary.p50Minutes).toBe(37.5);
    expect(summary.overallSlaPct).toBe(94);
    expect(summary.chartRows[0]?.testName).toBe("CBC");
  });

  it("builds Levey-Jennings Z-score points in chronological order", () => {
    const series = buildLeveyJenningsZSeries([
      {
        id: "2",
        tenant_id: "t",
        test_id: "x",
        lot_id: "l",
        level: "L2",
        target_mean: "100",
        target_sd: "5",
        observed_value: "110",
        run_date: "2026-12-02",
        status: "warning",
      } as never,
      {
        id: "1",
        tenant_id: "t",
        test_id: "x",
        lot_id: "l",
        level: "L1",
        target_mean: "100",
        target_sd: "5",
        observed_value: "95",
        run_date: "2026-12-01",
        status: "accepted",
      } as never,
    ]);
    expect(series.map((p) => p.zScore)).toEqual([-1, 2]);
  });

  it("computes NABL rejection Pareto frequency and cumulative percent", () => {
    const pareto = buildRejectionPareto([
      "[HEM] Hemolyzed: difficult draw",
      "[HEM] Hemolyzed",
      "[CLT] Clotted",
      "[QNS] QNS: pediatric",
    ]);
    expect(pareto[0]).toEqual({ category: "Hemolyzed", count: 2, cumulativePct: 50 });
    expect(pareto[pareto.length - 1]?.cumulativePct).toBe(100);
  });

  it("sorts Six Sigma analytes ascending by sigma score to highlight weakest assays", () => {
    const rows = evaluateAnalyteSixSigma([
      { analyte: "Glucose", teaPct: 10, biasPct: 1, cvPct: 1.5 },
      { analyte: "Sodium", teaPct: 4, biasPct: 1.5, cvPct: 1.2 },
    ]);
    expect(rows[0]?.analyte).toBe("Sodium");
    expect(rows[0]?.grade).toBe("unacceptable");
    expect(rows[1]?.grade).toBe("world_class");
  });
});
