import { describe, expect, it } from "vitest";
import {
  buildAbcVedChartRows,
  buildExpiryRiskBuckets,
  buildSlowMoverSummary,
  computeMarginSummary,
} from "./pharmacy-analytics.utils";

describe("Pharmacy Analytics Suite helpers (MB-262)", () => {
  it("buckets near-expiry batches into 0-30d, 31-60d, and 61-90d risk windows", () => {
    const buckets = buildExpiryRiskBuckets([
      {
        drug_name: "A",
        batch_number: "B1",
        expiry_date: "2026-12-20",
        quantity_on_hand: 40,
        days_until_expiry: 15,
      },
      {
        drug_name: "B",
        batch_number: "B2",
        expiry_date: "2027-01-25",
        quantity_on_hand: 25,
        days_until_expiry: 45,
      },
      {
        drug_name: "C",
        batch_number: "B3",
        expiry_date: "2027-02-20",
        quantity_on_hand: 10,
        days_until_expiry: 75,
      },
      {
        drug_name: "D",
        batch_number: "B4",
        expiry_date: "2027-06-01",
        quantity_on_hand: 99,
        days_until_expiry: 150,
      },
    ] as never);
    expect(buckets).toEqual([
      { bucket: "0-30d", batches: 1, unitsAtRisk: 40 },
      { bucket: "31-60d", batches: 1, unitsAtRisk: 25 },
      { bucket: "61-90d", batches: 1, unitsAtRisk: 10 },
    ]);
  });

  it("aggregates ABC-VED matrix counts and annual values", () => {
    const rows = buildAbcVedChartRows([
      { drug_name: "Meropenem", annual_value: "50000", abc_class: "A", ved_class: "V" },
      { drug_name: "Insulin", annual_value: "25000", abc_class: "A", ved_class: "E" },
      { drug_name: "Vitamin C", annual_value: "1200", abc_class: "C", ved_class: "D" },
    ] as never);
    expect(rows[0]).toEqual({
      abcClass: "A",
      vital: 1,
      essential: 1,
      desirable: 0,
      annualValue: 75000,
    });
    expect(rows[2]?.desirable).toBe(1);
  });

  it("computes slow-mover locked capital and gross margin buckets", () => {
    const slow = buildSlowMoverSummary([
      { drug_name: "Drug Slow", current_stock: 20, stock_value: "4200.50", days_idle: 120 },
      { drug_name: "Drug Idle", current_stock: 10, stock_value: "950.00", days_idle: 95 },
    ] as never);
    expect(slow.totalLockedValue).toBe(5150.5);
    expect(slow.topSlowMovers[0]?.drugName).toBe("Drug Slow");

    const margins = computeMarginSummary([
      { drugName: "D1", mrp: 100, ptr: 92 },
      { drugName: "D2", mrp: 100, ptr: 75 },
    ]);
    expect(margins.lowMarginCount).toBe(1);
    expect(margins.avgMarginPct).toBe(16.5);
  });
});
