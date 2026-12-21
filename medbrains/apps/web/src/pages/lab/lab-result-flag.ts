import type { LabResultFlag } from "@medbrains/types";

/** Parses common lab reference ranges like "13.0-17.0", "< 200", or ">= 40". */
export function parseReferenceRange(
  raw: string | null | undefined,
): { min?: number; max?: number } | null {
  const text = raw?.trim();
  if (!text) return null;
  const lt = /^(?:<=|≤|<)\s*(-?\d+(?:\.\d+)?)/.exec(text);
  if (lt) return { max: Number(lt[1]) };
  const gt = /^(?:>=|≥|>)\s*(-?\d+(?:\.\d+)?)/.exec(text);
  if (gt) return { min: Number(gt[1]) };
  const span = /^(-?\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(-?\d+(?:\.\d+)?)/i.exec(text);
  if (!span) return null;
  const [min, max] = [Number(span[1]), Number(span[2])];
  return Number.isFinite(min) && Number.isFinite(max) && max >= min ? { min, max } : null;
}

/** Suggests a live lab result flag from a typed numeric value and reference range. */
export function suggestLabResultFlag(
  rawValue: string,
  normalRange: string | null | undefined,
): LabResultFlag | undefined {
  const num = Number(rawValue.trim());
  const bounds = rawValue.trim() && Number.isFinite(num) ? parseReferenceRange(normalRange) : null;
  if (!bounds) return undefined;
  const span = Math.max(
    bounds.min !== undefined && bounds.max !== undefined
      ? bounds.max - bounds.min
      : Math.abs(bounds.max ?? bounds.min ?? 1),
    1,
  );
  if (bounds.min !== undefined && num < bounds.min)
    return bounds.min - num >= span * 0.5 ? "critical_low" : "low";
  if (bounds.max !== undefined && num > bounds.max)
    return num - bounds.max >= span * 0.5 ? "critical_high" : "high";
  return "normal";
}

/** Computes signed percentage change from a prior numeric lab value (null if invalid or zero). */
export function computeDeltaPercent(
  currentRaw: string,
  previousRaw: string | null | undefined,
): number | null {
  const cur = Number(currentRaw.trim());
  const prev = Number((previousRaw ?? "").trim());
  if (!currentRaw.trim() || !previousRaw?.trim() || !Number.isFinite(cur) || !Number.isFinite(prev))
    return null;
  if (Math.abs(prev) < 1e-9) return null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}

/** Summarizes critical and non-critical abnormal counts across draft lab result rows. */
export function summarizeLabDraftFlags(
  rows: readonly { parameter_name: string; value: string; unit?: string; flag?: LabResultFlag }[],
): { criticalLabels: string[]; abnormalCount: number } {
  const criticalLabels: string[] = [];
  let abnormalCount = 0;
  for (const row of rows) {
    if (row.flag === "critical_high" || row.flag === "critical_low") {
      const label = [row.parameter_name || "Parameter", row.value, row.unit]
        .filter(Boolean)
        .join(" ");
      criticalLabels.push(label);
    } else if (row.flag === "high" || row.flag === "low" || row.flag === "abnormal") {
      abnormalCount += 1;
    }
  }
  return { criticalLabels, abnormalCount };
}

/** Evaluates whether draft lab results are eligible for autoverification or require pathologist review. */
export function evaluateLabAutoverifyReadiness(
  rows: readonly { parameter_name: string; value: string; unit?: string; flag?: LabResultFlag }[],
): {
  status: "autoverify_eligible" | "review_required" | "critical_hold" | "incomplete";
  label: string;
} {
  const filled = rows.filter((r) => r.value.trim().length > 0);
  if (filled.length === 0) return { status: "incomplete", label: "Awaiting values" };
  const { criticalLabels, abnormalCount } = summarizeLabDraftFlags(filled);
  if (criticalLabels.length > 0) {
    return { status: "critical_hold", label: "Critical hold · IPSG 2" };
  }
  const hasUnflagged = filled.some((r) => !r.flag);
  if (abnormalCount > 0 || hasUnflagged) {
    return { status: "review_required", label: "Pathologist review" };
  }
  return { status: "autoverify_eligible", label: "Auto-verify eligible" };
}
