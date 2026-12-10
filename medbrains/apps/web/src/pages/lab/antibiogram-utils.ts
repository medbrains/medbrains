/**
 * CLSI M39 cumulative antibiogram aggregation utilities (`MB-263`).
 *
 * Mirrors `medbrains-lab::antibiogram` so the microbiology UI can compute
 * deduplicated first-isolate `%S` matrices and flag `n < 30` low-confidence cells.
 */

export type SusceptibilityInterpretation = "susceptible" | "intermediate" | "resistant";

export interface CultureIsolateRow {
  patientId: string;
  organism: string;
  antibiotic: string;
  interpretation: SusceptibilityInterpretation;
  micMgL?: number;
  zoneMm?: number;
  collectedAtEpochSecs: number;
}

export interface AntibiogramCell {
  organism: string;
  antibiotic: string;
  testedCount: number;
  susceptibleCount: number;
  intermediateCount: number;
  resistantCount: number;
  susceptiblePct: number;
  lowConfidenceClsiM39: boolean;
}

export interface AntibiogramMatrix {
  organisms: string[];
  antibiotics: string[];
  cellMap: Map<string, AntibiogramCell>;
  lowConfidenceCells: number;
}

/** Minimum unique first isolates per CLSI M39 for statistically reliable `%S`. */
export const CLSI_M39_MIN_ISOLATES = 30;

/** Finds earliest collection timestamp per `(patientId, organism)` pair. */
function findEarliestTimestamps(rows: ReadonlyArray<CultureIsolateRow>): Map<string, number> {
  const earliest = new Map<string, number>();
  for (const row of rows) {
    const patient = row.patientId.trim();
    const organism = row.organism.trim();
    if (!patient || !organism) continue;
    const key = `${patient}\0${organism}`;
    const prev = earliest.get(key);
    if (prev === undefined || row.collectedAtEpochSecs < prev) {
      earliest.set(key, row.collectedAtEpochSecs);
    }
  }
  return earliest;
}

/**
 * Computes CLSI M39 cumulative antibiogram cells using first isolate per patient per organism.
 */
export function computeCumulativeAntibiogram(
  rows: ReadonlyArray<CultureIsolateRow>,
): AntibiogramCell[] {
  const earliest = findEarliestTimestamps(rows);
  const seenDrug = new Set<string>();
  const tallies = new Map<
    string,
    { organism: string; antibiotic: string; tested: number; s: number; i: number; r: number }
  >();

  for (const row of rows) {
    const patient = row.patientId.trim();
    const organism = row.organism.trim();
    const antibiotic = row.antibiotic.trim();
    if (!patient || !organism || !antibiotic) continue;
    if (earliest.get(`${patient}\0${organism}`) !== row.collectedAtEpochSecs) continue;

    const dedupeKey = `${patient}\0${organism}\0${antibiotic}`;
    if (seenDrug.has(dedupeKey)) continue;
    seenDrug.add(dedupeKey);

    const cellKey = `${organism}\0${antibiotic}`;
    const entry = tallies.get(cellKey) ?? {
      organism,
      antibiotic,
      tested: 0,
      s: 0,
      i: 0,
      r: 0,
    };
    entry.tested += 1;
    if (row.interpretation === "susceptible") entry.s += 1;
    else if (row.interpretation === "intermediate") entry.i += 1;
    else entry.r += 1;
    tallies.set(cellKey, entry);
  }

  return [...tallies.values()]
    .sort(
      (a, b) => a.organism.localeCompare(b.organism) || a.antibiotic.localeCompare(b.antibiotic),
    )
    .map((t) => ({
      organism: t.organism,
      antibiotic: t.antibiotic,
      testedCount: t.tested,
      susceptibleCount: t.s,
      intermediateCount: t.i,
      resistantCount: t.r,
      susceptiblePct: t.tested > 0 ? Math.round((t.s * 1000) / t.tested) / 10 : 0,
      lowConfidenceClsiM39: t.tested < CLSI_M39_MIN_ISOLATES,
    }));
}

/** Pivots antibiogram cells into a sorted organism × antibiotic lookup matrix. */
export function buildAntibiogramMatrix(cells: ReadonlyArray<AntibiogramCell>): AntibiogramMatrix {
  const organisms = [...new Set(cells.map((c) => c.organism))].sort();
  const antibiotics = [...new Set(cells.map((c) => c.antibiotic))].sort();
  const cellMap = new Map<string, AntibiogramCell>();
  let lowConfidenceCells = 0;

  for (const cell of cells) {
    cellMap.set(`${cell.organism}\0${cell.antibiotic}`, cell);
    if (cell.lowConfidenceClsiM39) lowConfidenceCells += 1;
  }

  return { organisms, antibiotics, cellMap, lowConfidenceCells };
}

/** Builds a concise CLSI reference dataset for previewing the antibiogram heatmap. */
export function buildBaselineAntibiogramPreview(): AntibiogramCell[] {
  const seed: ReadonlyArray<[string, string, number, number, number, number]> = [
    ["Escherichia coli", "Amikacin", 64, 58, 2, 4],
    ["Escherichia coli", "Ceftriaxone", 64, 34, 3, 27],
    ["Escherichia coli", "Meropenem", 64, 61, 1, 2],
    ["Klebsiella pneumoniae", "Amikacin", 38, 28, 2, 8],
    ["Klebsiella pneumoniae", "Ceftriaxone", 38, 14, 2, 22],
    ["Klebsiella pneumoniae", "Meropenem", 38, 31, 1, 6],
    ["Pseudomonas aeruginosa", "Amikacin", 18, 14, 1, 3],
    ["Pseudomonas aeruginosa", "Meropenem", 18, 13, 1, 4],
  ];
  return seed.map(([organism, antibiotic, testedCount, s, i, r]) => ({
    organism,
    antibiotic,
    testedCount,
    susceptibleCount: s,
    intermediateCount: i,
    resistantCount: r,
    susceptiblePct: Math.round((s * 1000) / testedCount) / 10,
    lowConfidenceClsiM39: testedCount < CLSI_M39_MIN_ISOLATES,
  }));
}
