/**
 * Pure aggregation utilities for Lab LIS Analytics Suite (`MB-265`).
 *
 * Computes TAT P50/P90 percentiles, Levey-Jennings Z-score series, Six Sigma
 * quality summaries, and NABL Pre-Analytical Rejection Pareto distributions.
 */

import type { LabQcResult, LabTatAnalyticsRow } from "@medbrains/types";
import { PRE_ANALYTICAL_REJECTION_CODES } from "./SampleRejectionModal";
import { computeSixSigmaMetric, type SixSigmaGrade } from "./westgard-six-sigma";

export interface TatSummaryMetrics {
  p50Minutes: number;
  p90Minutes: number;
  overallSlaPct: number;
  chartRows: Array<{ testName: string; avgMinutes: number; p95Minutes: number }>;
}

export interface LeveyJenningsZPoint {
  runLabel: string;
  zScore: number;
  level: string;
}

export interface RejectionParetoRow {
  category: string;
  count: number;
  cumulativePct: number;
}

export interface AnalyteSigmaInput {
  analyte: string;
  teaPct: number;
  biasPct: number;
  cvPct: number;
}

export interface AnalyteSigmaRow {
  analyte: string;
  sigma: number;
  grade: SixSigmaGrade;
}

/** Computes a linear-interpolated percentile (`p` in `0..100`) on a numeric array. */
export function computePercentile(values: ReadonlyArray<number>, p: number): number {
  const valid = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const rank = (Math.min(100, Math.max(0, p)) / 100) * (valid.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const loVal = valid[lo] ?? 0;
  const hiVal = valid[hi] ?? loVal;
  return Math.round((loVal + (hiVal - loVal) * (rank - lo)) * 10) / 10;
}

/** Aggregates lab turnaround rows into P50/P90 summary KPIs and top-8 bar chart series. */
export function computeTatSummary(rows: ReadonlyArray<LabTatAnalyticsRow>): TatSummaryMetrics {
  const avgMins = rows
    .map((r) => r.avg_tat_minutes)
    .filter((v): v is number => v != null && Number.isFinite(v));
  const totalOrders = rows.reduce((sum, r) => sum + r.total_orders, 0);
  const totalWithinSla = rows.reduce((sum, r) => sum + r.within_sla, 0);
  const chartRows = [...rows]
    .sort((a, b) => (b.p95_tat_minutes ?? 0) - (a.p95_tat_minutes ?? 0))
    .slice(0, 8)
    .map((r) => ({
      testName: r.test_name.slice(0, 18),
      avgMinutes: Math.round(r.avg_tat_minutes ?? 0),
      p95Minutes: Math.round(r.p95_tat_minutes ?? 0),
    }));

  return {
    p50Minutes: computePercentile(avgMins, 50),
    p90Minutes: computePercentile(avgMins, 90),
    overallSlaPct: totalOrders > 0 ? Math.round((totalWithinSla * 1000) / totalOrders) / 10 : 0,
    chartRows,
  };
}

/** Converts chronological QC runs into a normalized Levey-Jennings Z-score chart series. */
export function buildLeveyJenningsZSeries(
  qcResults: ReadonlyArray<LabQcResult>,
): LeveyJenningsZPoint[] {
  return [...qcResults]
    .filter(
      (r) =>
        r.observed_value != null &&
        r.target_mean != null &&
        r.target_sd != null &&
        Number(r.target_sd) > 0,
    )
    .sort((a, b) => (a.run_date ?? "").localeCompare(b.run_date ?? ""))
    .slice(-30)
    .map((r, idx) => {
      const z = (Number(r.observed_value) - Number(r.target_mean)) / Number(r.target_sd);
      return {
        runLabel: r.run_date ? `${r.run_date} (${r.level})` : `Run ${idx + 1}`,
        zScore: Math.round(z * 100) / 100,
        level: r.level,
      };
    });
}

/** Extracts standardized NABL rejection category label from a persisted rejection string. */
function classifyRejectionReason(reason: string): string {
  const lower = reason.toLowerCase();
  for (const item of PRE_ANALYTICAL_REJECTION_CODES) {
    if (
      lower.includes(`[${item.code.toLowerCase()}]`) ||
      lower.includes(item.label.toLowerCase())
    ) {
      return item.label;
    }
  }
  return "Other";
}

/** Builds a descending Pareto frequency and cumulative percentage series of specimen rejections. */
export function buildRejectionPareto(reasons: ReadonlyArray<string>): RejectionParetoRow[] {
  const counts = new Map<string, number>();
  for (const raw of reasons) {
    if (!raw.trim()) continue;
    const category = classifyRejectionReason(raw);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const total = [...counts.values()].reduce((sum, c) => sum + c, 0);
  if (total === 0) return [];

  let running = 0;
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([category, count]) => {
      running += count;
      return {
        category,
        count,
        cumulativePct: Math.round((running * 1000) / total) / 10,
      };
    });
}

/** Evaluates Six Sigma scores across a list of core laboratory analytes. */
export function evaluateAnalyteSixSigma(
  inputs: ReadonlyArray<AnalyteSigmaInput>,
): AnalyteSigmaRow[] {
  const rows: AnalyteSigmaRow[] = [];
  for (const item of inputs) {
    const res = computeSixSigmaMetric(item.teaPct, item.biasPct, item.cvPct);
    if (res) rows.push({ analyte: item.analyte, sigma: res.sigma, grade: res.grade });
  }
  return rows.sort((a, b) => a.sigma - b.sigma);
}
