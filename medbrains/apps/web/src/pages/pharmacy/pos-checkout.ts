/**
 * Why the counter cannot take payment yet — or null when it can.
 *
 * The counter used to grey its button out with no word of why. The commonest
 * reason was that "Received" defaulted to zero, so every priced basket was
 * blocked until the cashier guessed at a field. Tender now lives in the
 * payment step; what is left here are the reasons a sale truly cannot go,
 * each phrased as the fix.
 */
export interface PosCheckoutLine {
  drugName: string;
  quantity: number;
  unitPrice: number;
  /** Catalogue schedule: X/NDPS never at the counter; H/H1 against a prescription. */
  schedule?: string | null;
  isControlled?: boolean;
  /** Catalogue stock when the line was added; the server re-checks it. */
  stock?: number | null;
  /** MRP of the batch the line will come from; nothing may sell above it. */
  mrp?: number | null;
  /** Earliest FEFO batch expiry date (`YYYY-MM-DD`); expired batches are blocked. */
  expiryDate?: string | null;
}

/** A discount off MRP over the hospital's limit needs a reason and an approver. */
export interface PosDiscountCheck {
  offMrpPercent: number;
  /** `null` when the limit could not be loaded — then any discount waits. */
  limitPercent: number | null;
  canApprove: boolean;
  reason: string;
}

/**
 * The prescription a customer brings for a Schedule H or H1 medicine:
 * the patient named (or a registered patient picked), and for H1 the
 * prescriber and the patient's address (Rule 65).
 */
export interface CounterRx {
  patientLinked: boolean;
  name: string;
  phone: string;
  address: string;
  prescriberName: string;
  prescriberRegistration: string;
}

export const EMPTY_COUNTER_RX: CounterRx = {
  patientLinked: false,
  name: "",
  phone: "",
  address: "",
  prescriberName: "",
  prescriberRegistration: "",
};

export interface PosCheckoutState {
  canEditAmounts: boolean;
  /** For Schedule H/H1 lines; absent where the counter doesn't capture it. */
  rx?: CounterRx;
  lines: readonly PosCheckoutLine[];
  allergyBlocked: boolean;
  /** A server safety refusal stands and no override reason can clear it. */
  safetyBlocked: boolean;
  discount?: PosDiscountCheck;
  /** Hospital IANA timezone used for business-date batch expiry checks. */
  timeZone?: string;
}

/** Mirrors the server's counter rule in `create_pos_sale` (D&C Act / NDPS Act). */
const PRESCRIPTION_ONLY = new Set(["H", "H1", "X", "NDPS"]);
const NEVER_AT_COUNTER = new Set(["X", "NDPS"]);

export function isPrescriptionOnly(line: Pick<PosCheckoutLine, "schedule" | "isControlled">) {
  return Boolean(line.isControlled) || PRESCRIPTION_ONLY.has(line.schedule ?? "");
}

/** Schedule H or H1: sold here against the prescription the customer brings. */
export function needsCounterRx(line: Pick<PosCheckoutLine, "schedule" | "isControlled">) {
  return !line.isControlled && (line.schedule === "H" || line.schedule === "H1");
}

const NEAR_EXPIRY_DAYS = 30;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Resolves `now` to midnight UTC milliseconds of the hospital business date in `timeZone`. */
function businessDateUtcMs(now: Date, timeZone?: string): number {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      const y = Number(parts.find((p) => p.type === "year")?.value);
      const mo = Number(parts.find((p) => p.type === "month")?.value);
      const d = Number(parts.find((p) => p.type === "day")?.value);
      if (Number.isInteger(y) && Number.isInteger(mo) && Number.isInteger(d)) {
        return Date.UTC(y, mo - 1, d);
      }
    } catch {
      // Invalid IANA timezone falls back to UTC calendar date below.
    }
  }
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * Classifies a batch expiry date (`YYYY-MM-DD`) into expired (`<= 0d`, matching server FEFO
 * `expiry_date > CURRENT_DATE`), near-expiry (`1..=30d`), ok, or unknown (invalid calendar date).
 */
export function classifyBatchExpiry(
  expiryDate: string | null | undefined,
  now: Date = new Date(),
  timeZone?: string,
): { status: "expired" | "near_expiry" | "ok" | "unknown"; daysLeft: number | null } {
  const m = ISO_DATE_RE.exec((expiryDate ?? "").trim());
  if (!m) return { status: "unknown", daysLeft: null };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const expUtc = Date.UTC(year, month - 1, day);
  const check = new Date(expUtc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return { status: "unknown", daysLeft: null };
  }
  const todayUtc = businessDateUtcMs(now, timeZone);
  const daysLeft = Math.floor((expUtc - todayUtc) / 86_400_000);
  if (daysLeft <= 0) return { status: "expired", daysLeft };
  if (daysLeft <= NEAR_EXPIRY_DAYS) return { status: "near_expiry", daysLeft };
  return { status: "ok", daysLeft };
}

/** Returns the first counter-level blocker for one POS basket line, or `null` if sellable. */
function lineBlocker(line: PosCheckoutLine, timeZone?: string): string | null {
  if (line.isControlled || NEVER_AT_COUNTER.has(line.schedule ?? "")) {
    const label = line.schedule ? `Schedule ${line.schedule}` : "a controlled drug";
    return `${line.drugName} is ${label} — dispense it against a prescription from the Rx queue.`;
  }
  if (classifyBatchExpiry(line.expiryDate, undefined, timeZone).status === "expired") {
    return `${line.drugName} batch expired on ${line.expiryDate} — select a non-expired FEFO batch.`;
  }
  if (!Number.isInteger(line.quantity) || line.quantity < 1) {
    return `Set a quantity of at least 1 for ${line.drugName}.`;
  }
  if (line.stock != null && line.quantity > line.stock) {
    return `Only ${line.stock} of ${line.drugName} in stock — lower the quantity.`;
  }
  if (!(line.unitPrice > 0)) {
    return `${line.drugName} has no selling price — enter the price on its line.`;
  }
  if (line.mrp && line.unitPrice > line.mrp + 1e-9) {
    return `${line.drugName} is priced above its MRP of ₹${line.mrp} — the most it may sell for.`;
  }
  return null;
}

const DISCOUNT_REASON_MIN = 5;

function discountBlocker(check: PosDiscountCheck): string | null {
  if (check.offMrpPercent <= 0) return null;
  if (check.limitPercent === null) {
    return "The discount limit could not be checked — remove the discount or try again.";
  }
  if (check.offMrpPercent <= check.limitPercent + 1e-9) return null;
  const over = `A ${check.offMrpPercent.toFixed(2)}% discount is over the ${check.limitPercent}% limit`;
  if (!check.canApprove) return `${over} — a supervisor with discount approval must ring it.`;
  if (check.reason.trim().length < DISCOUNT_REASON_MIN) return `${over} — give the reason.`;
  return null;
}

/** Discount off MRP across the bill, price cuts and bill discount together. */
export function offMrpPercent(mrpValue: number, netBeforeTax: number): number {
  if (!(mrpValue > 0)) return 0;
  return Math.max(0, Math.round(((mrpValue - netBeforeTax) * 10000) / mrpValue) / 100);
}

/** What the prescription record still lacks for the H/H1 lines in the basket. */
export function counterRxBlocker(lines: readonly PosCheckoutLine[], rx?: CounterRx): string | null {
  const scheduled = lines.filter(needsCounterRx);
  if (scheduled.length === 0) return null;
  const filled = (v?: string) => Boolean(v?.trim());
  if (!rx || (!rx.patientLinked && !(filled(rx.name) && filled(rx.phone)))) {
    return "Schedule H/H1: pick the patient, or enter their name and mobile from the prescription.";
  }
  if (scheduled.some((l) => l.schedule === "H1")) {
    if (!filled(rx.prescriberName) || !filled(rx.prescriberRegistration)) {
      return "Schedule H1: enter the prescriber's name and registration number.";
    }
    if (!filled(rx.address)) return "Schedule H1: enter the patient's address.";
  }
  return null;
}

export function posCheckoutBlocker(state: PosCheckoutState): string | null {
  if (!state.canEditAmounts)
    return "Your role cannot edit sale amounts, so it cannot take payment.";
  if (state.lines.length === 0) return "Add a medicine to start the sale.";
  for (const line of state.lines) {
    const reason = lineBlocker(line, state.timeZone);
    if (reason) return reason;
  }
  const rxReason = counterRxBlocker(state.lines, state.rx);
  if (rxReason) return rxReason;
  if (state.discount) {
    const reason = discountBlocker(state.discount);
    if (reason) return reason;
  }
  if (state.allergyBlocked) return "Record the allergy override reason first.";
  if (state.safetyBlocked) return "Resolve the medication safety stop above first.";
  return null;
}

/**
 * The amount to collect, rounded up to the paisa. The server totals in exact
 * decimals and refuses a sale whose amount received is short by any fraction,
 * so a float total that rounds down (or lands at 9.8999…) would be refused.
 */
export function toPayable(total: number): number {
  const paise = Math.round(total * 1e4) / 1e2;
  return Math.ceil(paise) / 100;
}

export interface PosTotalsLine {
  quantity: number;
  /** Selling price per unit, GST included — MRP at most. */
  unitPrice: number;
  /** The drug's own GST rate from the catalogue — medicines are 0, 5, 12 or 18%. */
  gstRate: number;
}

/**
 * What a basket comes to.
 *
 * MRP includes GST (Legal Metrology (Packaged Commodities) Rules, r.2(m)), so
 * the customer pays the price on the strip less any discount — GST is the part
 * of that which is tax, worked out on the value after discount (CGST Act
 * s.15(3)), not added on top. The server computes the same.
 */
export function posTotals(lines: readonly PosTotalsLine[], discountPercent: number) {
  const keep = 1 - Math.min(Math.max(discountPercent, 0), 100) / 100;
  let gross = 0;
  let gst = 0;
  for (const line of lines) {
    const value = line.quantity * line.unitPrice;
    gross += value;
    gst += (value * keep * line.gstRate) / (100 + line.gstRate);
  }
  const total = toPayable(gross * keep);
  return { gross, discount: gross - gross * keep, gst, total };
}
