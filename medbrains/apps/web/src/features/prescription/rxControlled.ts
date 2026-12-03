import type { FormularyDrug } from "./rxModel";

/**
 * Why a drug needs a fresh, written prescription every time, in words, or null when it does not:
 * NDPS narcotics and psychotropics, Schedule X and Schedule H1. The one test the safety panel,
 * the refill rule and Repeat last prescription share. An unknown drug or schedule is not
 * treated as controlled; nothing is guessed.
 */
export function controlledLabel(drug: FormularyDrug | undefined): string | null {
  if (drug?.controlled) return "Controlled drug (NDPS)";
  if (drug?.schedule === "X" || drug?.schedule === "H1") return `Schedule ${drug.schedule}`;
  return null;
}
