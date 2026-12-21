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
