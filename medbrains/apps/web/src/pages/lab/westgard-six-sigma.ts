/**
 * Clinical laboratory Westgard cross-level multirules & Six Sigma evaluator (`MB-264`).
 *
 * Implements NABL ISO 15189:2022 QC rules (`1_2s`, `1_3s`, `2_2s`, `R_4s`, `4_1s`, `10x`)
 * and Six Sigma quality metric `(TEa% - |Bias%|) / CV%`.
 */

export type WestgardRule = "1_2s" | "1_3s" | "2_2s" | "R_4s" | "4_1s" | "10x";
export type SixSigmaGrade = "world_class" | "excellent" | "good" | "marginal" | "unacceptable";

export interface QcPoint {
  level: 1 | 2 | 3;
  value: number;
  mean: number;
  sd: number;
}

export interface WestgardEvaluation {
  status: "in_control" | "warning" | "out_of_control";
  triggeredRules: WestgardRule[];
  lockPatientRelease: boolean;
}

/** Computes z-score `(value - mean) / sd` safely. */
function zScore(p: QcPoint): number {
  return p.sd > 0 ? (p.value - p.mean) / p.sd : 0;
}

/** Evaluates consecutive same-side runs (`4_1s`, `10x`) on a z-score series. */
function checkConsecutiveRules(zs: number[], triggered: Set<WestgardRule>): void {
  if (zs.length >= 4) {
    const last4 = zs.slice(-4);
    if (last4.every((z) => z > 1) || last4.every((z) => z < -1)) triggered.add("4_1s");
  }
  if (zs.length >= 10) {
    const last10 = zs.slice(-10);
    if (last10.every((z) => z > 0) || last10.every((z) => z < 0)) triggered.add("10x");
  }
}

/** Evaluates pair rules (`2_2s`, `R_4s`) across the last two QC runs. */
function checkPairRules(prev: number, latest: number, triggered: Set<WestgardRule>): void {
  if ((latest >= 2 && prev >= 2) || (latest <= -2 && prev <= -2)) triggered.add("2_2s");
  if (Math.abs(latest - prev) >= 4 && Math.sign(latest) !== Math.sign(prev)) triggered.add("R_4s");
}

/** Maps a Six Sigma score to a NABL/CLIA performance tier. */
function gradeSixSigma(sigma: number): SixSigmaGrade {
  const bands: ReadonlyArray<[number, SixSigmaGrade]> = [
    [6, "world_class"],
    [5, "excellent"],
    [4, "good"],
    [3, "marginal"],
  ];
  return bands.find(([min]) => sigma >= min)?.[1] ?? "unacceptable";
}

/**
 * Evaluates a chronological series of single- or multi-level IQC points against
 * Westgard multirules and determines whether patient result release must lock.
 */
export function evaluateWestgardMultirules(points: ReadonlyArray<QcPoint>): WestgardEvaluation {
  if (points.length === 0) {
    return { status: "in_control", triggeredRules: [], lockPatientRelease: false };
  }
  const zs = points.map(zScore);
  const triggered = new Set<WestgardRule>();
  const latest = zs[zs.length - 1] ?? 0;

  if (Math.abs(latest) >= 3) triggered.add("1_3s");
  else if (Math.abs(latest) >= 2) triggered.add("1_2s");
  if (zs.length >= 2) checkPairRules(zs[zs.length - 2] ?? 0, latest, triggered);
  checkConsecutiveRules(zs, triggered);

  const triggeredRules = [...triggered];
  const hasReject = triggeredRules.some((r) => r !== "1_2s");
  const status = hasReject
    ? "out_of_control"
    : triggeredRules.length > 0
      ? "warning"
      : "in_control";
  return { status, triggeredRules, lockPatientRelease: hasReject };
}

/** Computes Six Sigma quality metric `(TEa% - |Bias%|) / CV%` per CLIA/NABL standards. */
export function computeSixSigmaMetric(
  teaPercent: number,
  biasPercent: number,
  cvPercent: number,
): { sigma: number; grade: SixSigmaGrade } | null {
  const valid =
    Number.isFinite(teaPercent) &&
    Number.isFinite(biasPercent) &&
    Number.isFinite(cvPercent) &&
    cvPercent > 0;
  if (!valid) return null;
  const sigma = Math.round(((teaPercent - Math.abs(biasPercent)) / cvPercent) * 100) / 100;
  return { sigma, grade: gradeSixSigma(sigma) };
}
