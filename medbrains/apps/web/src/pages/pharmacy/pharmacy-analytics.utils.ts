/**
 * Pure aggregation utilities for the Pharmacy Analytics Suite (`MB-262`).
 *
 * Computes Expiry-at-Risk 30/60/90d buckets, ABC-VED inventory matrix summaries,
 * slow-mover/dead-stock capital lockup, and retail margin bands.
 */

import type { NearExpiryRow, PharmacyAbcVedRow, PharmacyDeadStockRow } from "@medbrains/types";

export interface ExpiryRiskBucket {
  bucket: "0-30d" | "31-60d" | "61-90d";
  batches: number;
  unitsAtRisk: number;
}

export interface AbcVedChartRow {
  abcClass: "A" | "B" | "C";
  vital: number;
  essential: number;
  desirable: number;
  annualValue: number;
}

export interface SlowMoverBarRow {
  drugName: string;
  stockValue: number;
  daysIdle: number;
}

export interface MarginSnapshotInput {
  drugName: string;
  mrp: number;
  ptr: number;
}

export interface MarginSummary {
  avgMarginPct: number;
  lowMarginCount: number;
  buckets: Array<{ band: string; count: number }>;
}

/** Buckets near-expiry batches into 0–30d, 31–60d, and 61–90d risk windows. */
export function buildExpiryRiskBuckets(rows: ReadonlyArray<NearExpiryRow>): ExpiryRiskBucket[] {
  const buckets: ExpiryRiskBucket[] = [
    { bucket: "0-30d", batches: 0, unitsAtRisk: 0 },
    { bucket: "31-60d", batches: 0, unitsAtRisk: 0 },
    { bucket: "61-90d", batches: 0, unitsAtRisk: 0 },
  ];

  for (const row of rows) {
    const days = row.days_until_expiry;
    if (days > 90) continue;
    const target = days <= 30 ? buckets[0] : days <= 60 ? buckets[1] : buckets[2];
    if (!target) continue;
    target.batches += 1;
    target.unitsAtRisk += Math.max(0, row.quantity_on_hand);
  }
  return buckets;
}

/** Aggregates ABC-VED inventory rows into a 3-class stacked chart + annual value summary. */
export function buildAbcVedChartRows(rows: ReadonlyArray<PharmacyAbcVedRow>): AbcVedChartRow[] {
  const map: Record<"A" | "B" | "C", AbcVedChartRow> = {
    A: { abcClass: "A", vital: 0, essential: 0, desirable: 0, annualValue: 0 },
    B: { abcClass: "B", vital: 0, essential: 0, desirable: 0, annualValue: 0 },
    C: { abcClass: "C", vital: 0, essential: 0, desirable: 0, annualValue: 0 },
  };

  for (const row of rows) {
    const cls = row.abc_class.toUpperCase();
    const bucket = cls === "A" ? map.A : cls === "B" ? map.B : map.C;
    const ved = (row.ved_class ?? "D").toUpperCase();
    if (ved === "V") bucket.vital += 1;
    else if (ved === "E") bucket.essential += 1;
    else bucket.desirable += 1;
    bucket.annualValue += Number(row.annual_value) || 0;
  }

  return [map.A, map.B, map.C].map((entry) => ({
    ...entry,
    annualValue: Math.round(entry.annualValue * 100) / 100,
  }));
}

/** Extracts the top-8 highest-value slow-moving / dead-stock items and total locked capital. */
export function buildSlowMoverSummary(rows: ReadonlyArray<PharmacyDeadStockRow>): {
  totalLockedValue: number;
  topSlowMovers: SlowMoverBarRow[];
} {
  let totalLockedValue = 0;
  const normalized: SlowMoverBarRow[] = [];

  for (const row of rows) {
    const value = Number(row.stock_value) || 0;
    totalLockedValue += value;
    normalized.push({
      drugName: row.drug_name.slice(0, 18),
      stockValue: Math.round(value * 100) / 100,
      daysIdle: row.days_idle ?? 0,
    });
  }

  const topSlowMovers = normalized.sort((a, b) => b.stockValue - a.stockValue).slice(0, 8);
  return {
    totalLockedValue: Math.round(totalLockedValue * 100) / 100,
    topSlowMovers,
  };
}

/** Computes average gross margin % and margin band distribution across priced drugs. */
export function computeMarginSummary(items: ReadonlyArray<MarginSnapshotInput>): MarginSummary {
  const counts = { under10: 0, band10to20: 0, band20to35: 0, over35: 0 };
  let sumMargin = 0;
  let validCount = 0;

  for (const item of items) {
    if (!Number.isFinite(item.mrp) || !Number.isFinite(item.ptr) || item.mrp <= 0) continue;
    const marginPct = ((item.mrp - item.ptr) / item.mrp) * 100;
    sumMargin += marginPct;
    validCount += 1;
    if (marginPct < 10) counts.under10 += 1;
    else if (marginPct < 20) counts.band10to20 += 1;
    else if (marginPct < 35) counts.band20to35 += 1;
    else counts.over35 += 1;
  }

  return {
    avgMarginPct: validCount > 0 ? Math.round((sumMargin * 10) / validCount) / 10 : 0,
    lowMarginCount: counts.under10,
    buckets: [
      { band: "<10%", count: counts.under10 },
      { band: "10-20%", count: counts.band10to20 },
      { band: "20-35%", count: counts.band20to35 },
      { band: ">=35%", count: counts.over35 },
    ],
  };
}
