/**
 * Frontend Marg ERP Pharmacy parity calculators & CSV bill parser (`MB-261`).
 *
 * Mirrors `medbrains-pharmacy::marg_parity` for live scheme dilution preview,
 * Rack-Shelf-Bin normalization, and distributor CSV invoice pre-flight validation.
 */

export interface SchemeCostPreview {
  totalUnits: number;
  grossBilled: number;
  tradeDiscountAmount: number;
  netBilled: number;
  effectiveUnitCost: number;
}

export interface DistributorBillCsvRow {
  itemName: string;
  batch: string;
  expiry: string;
  qty: number;
  freeQty: number;
  mrp: number;
  ptr: number;
  gstPct: number;
  hsn: string;
  effectiveUnitCost: number;
  lineTotal: number;
}

export interface DistributorCsvParseResult {
  rows: DistributorBillCsvRow[];
  errors: string[];
  taxableTotal: number;
  taxTotal: number;
  grandTotal: number;
}

const EXPECTED_HEADERS = [
  "item_name",
  "batch",
  "expiry",
  "qty",
  "free_qty",
  "mrp",
  "ptr",
  "gst_pct",
  "hsn",
] as const;

/** Rounds a number to `decimals` places cleanly. */
function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/** Computes diluted effective unit cost for `billedQty + freeQty` schemes and trade discount. */
export function computeSchemeEffectiveUnitCost(
  unitRate: number,
  billedQty: number,
  freeQty: number,
  tradeDiscountPct: number,
): SchemeCostPreview | null {
  if (
    !Number.isFinite(unitRate) ||
    unitRate < 0 ||
    !Number.isInteger(billedQty) ||
    billedQty <= 0 ||
    !Number.isInteger(freeQty) ||
    freeQty < 0 ||
    !Number.isFinite(tradeDiscountPct) ||
    tradeDiscountPct < 0 ||
    tradeDiscountPct > 100
  ) {
    return null;
  }
  const totalUnits = billedQty + freeQty;
  const grossBilled = roundTo(unitRate * billedQty, 2);
  const tradeDiscountAmount = roundTo((grossBilled * tradeDiscountPct) / 100, 2);
  const netBilled = roundTo(grossBilled - tradeDiscountAmount, 2);
  const effectiveUnitCost = roundTo(netBilled / totalUnits, 4);
  return { totalUnits, grossBilled, tradeDiscountAmount, netBilled, effectiveUnitCost };
}

/** Normalizes a Rack-Shelf-Bin string (e.g. `"r01/s02/b04"`) into `"R01-S02-B04"`, or `null`. */
export function normalizeRackLocation(raw: string): string | null {
  const parts = raw
    .trim()
    .split(/[-/:]/)
    .map((s) => s.trim().toUpperCase());
  if (parts.length !== 3) return null;
  if (parts.some((p) => p.length === 0 || p.length > 16 || !/^[A-Z0-9_.]+$/.test(p))) {
    return null;
  }
  return parts.join("-");
}

/** Splits one CSV line honoring double-quoted fields that contain commas. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let buf = "";
  let inQuotes = false;
  for (const ch of line) {
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      out.push(buf.trim());
      buf = "";
    } else {
      buf += ch;
    }
  }
  out.push(buf.trim());
  return out;
}

/** Parses one validated distributor CSV data row into a `DistributorBillCsvRow` or error string. */
function parseRow(lineNo: number, cols: string[]): { row?: DistributorBillCsvRow; error?: string } {
  if (cols.length !== EXPECTED_HEADERS.length) {
    return { error: `Line ${lineNo}: expected 9 columns, found ${cols.length}` };
  }
  const [itemName, batch, expiry, qtyRaw, freeRaw, mrpRaw, ptrRaw, gstRaw, hsn] = cols as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const qty = Number(qtyRaw);
  const freeQty = Number(freeRaw);
  const mrp = Number(mrpRaw);
  const ptr = Number(ptrRaw);
  const gstPct = Number(gstRaw);
  if (!itemName || !batch || !expiry || !hsn) {
    return { error: `Line ${lineNo}: item_name, batch, expiry, and hsn are required` };
  }
  if (
    !Number.isInteger(qty) ||
    qty <= 0 ||
    !Number.isInteger(freeQty) ||
    freeQty < 0 ||
    !Number.isFinite(mrp) ||
    !Number.isFinite(ptr) ||
    !Number.isFinite(gstPct) ||
    ptr < 0 ||
    mrp < ptr ||
    gstPct < 0
  ) {
    return { error: `Line ${lineNo}: invalid numeric qty/free_qty/mrp/ptr/gst_pct` };
  }
  const scheme = computeSchemeEffectiveUnitCost(ptr, qty, freeQty, 0);
  const lineTotal = roundTo(ptr * qty, 2);
  return {
    row: {
      itemName,
      batch,
      expiry,
      qty,
      freeQty,
      mrp,
      ptr,
      gstPct,
      hsn,
      effectiveUnitCost: scheme?.effectiveUnitCost ?? ptr,
      lineTotal,
    },
  };
}

/** Parses a Marg distributor CSV invoice string and returns preview rows, totals, and errors. */
export function parseDistributorBillCsv(csvText: string): DistributorCsvParseResult {
  const nonEmpty = csvText
    .split(/\r?\n/)
    .map((line, idx) => ({ line: line.trim(), lineNo: idx + 1 }))
    .filter((entry) => entry.line.length > 0);
  if (nonEmpty.length === 0) {
    return {
      rows: [],
      errors: ["Paste a distributor CSV invoice to preview."],
      taxableTotal: 0,
      taxTotal: 0,
      grandTotal: 0,
    };
  }
  const first = nonEmpty[0];
  const header = splitCsvLine(first?.line ?? "").map((h) => h.toLowerCase());
  const validHeader =
    header.length === EXPECTED_HEADERS.length &&
    EXPECTED_HEADERS.every((expected, i) => header[i] === expected);
  if (!validHeader) {
    return {
      rows: [],
      errors: [`Line ${first?.lineNo ?? 1}: header must be ${EXPECTED_HEADERS.join(",")}`],
      taxableTotal: 0,
      taxTotal: 0,
      grandTotal: 0,
    };
  }
  const rows: DistributorBillCsvRow[] = [];
  const errors: string[] = [];
  let taxableTotal = 0;
  let taxTotal = 0;

  for (const entry of nonEmpty.slice(1, 5001)) {
    const parsed = parseRow(entry.lineNo, splitCsvLine(entry.line));
    if (parsed.error) errors.push(parsed.error);
    if (parsed.row) {
      rows.push(parsed.row);
      taxableTotal += parsed.row.lineTotal;
      taxTotal += (parsed.row.lineTotal * parsed.row.gstPct) / 100;
    }
  }
  const roundedTaxable = roundTo(taxableTotal, 2);
  const roundedTax = roundTo(taxTotal, 2);
  return {
    rows,
    errors,
    taxableTotal: roundedTaxable,
    taxTotal: roundedTax,
    grandTotal: roundTo(roundedTaxable + roundedTax, 2),
  };
}
