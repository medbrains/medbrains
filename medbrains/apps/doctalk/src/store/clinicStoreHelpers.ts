/**
 * Pure state-transition helpers extracted from `clinicStore.ts` so store actions stay concise.
 */
import type { BedSlot, CaseSheetRecord, ClinicState } from "./clinicTypes";

/** Formats current wall-clock time as a compact HH:MM label. */
export function shortClockTime(): string {
  return new Date().toLocaleTimeString("en-IN", {
    // world-ok: DocTalk default clock format
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Resets a bed slot to clean empty state with the specified availability status. */
export function resetBedSlot(bed: BedSlot, status: BedSlot["status"]): BedSlot {
  return {
    ...bed,
    status,
    patient: "",
    diagnosis: "",
    allergies: [],
    admittedAt: "",
    notes: [],
  };
}

/** Builds a clean clinical-record wipe while preserving clinic settings and catalogs. */
export function emptyClinicalSlice(beds: BedSlot[]) {
  return {
    visits: [],
    caseSheets: [],
    pharmacy: [],
    labs: [],
    callbacks: [],
    bills: [],
    beds: beds.map((b) => resetBedSlot(b, "Available")),
  };
}

/** Computes the signed CaseSheet record plus downstream pharmacy/lab/callback/bill updates. */
export function buildSignedCaseSheetUpdate(
  state: ClinicState,
  entry: Omit<CaseSheetRecord, "id" | "date">,
  options?: { followUpLabel?: string; autoBill?: boolean },
): { sheet: CaseSheetRecord; patch: Partial<ClinicState> } {
  const nowLabel = shortClockTime();
  const sheet: CaseSheetRecord = { ...entry, id: `cs-${Date.now()}`, date: `Today ${nowLabel}` };
  const visit = state.visits.find((v) => v.id === entry.visitId);
  const rxTotal = entry.meds.reduce((sum, mName) => {
    const hit = state.catalogMeds.find((c) => c.name === mName);
    return sum + (hit?.price ?? 80);
  }, 0);
  const labTotal = entry.labs.reduce((sum, lName) => {
    const hit = state.catalogLabs.find((c) => c.name === lName);
    return sum + (hit?.price ?? 300);
  }, 0);
  const followUpLabel = options?.followUpLabel?.trim() ?? "";
  const shouldAutoBill = options?.autoBill ?? true;
  const totalBillAmount = state.clinic.consultFee + rxTotal + labTotal;

  return {
    sheet,
    patch: {
      caseSheets: [sheet, ...state.caseSheets],
      visits: state.visits.map((v) => (v.id === entry.visitId ? { ...v, status: "Completed" } : v)),
      pharmacy:
        entry.meds.length > 0
          ? [
              {
                id: `RX-${101 + state.pharmacy.length}`,
                patient: entry.patient,
                allergies: entry.allergies,
                meds: entry.meds,
                total: rxTotal,
                status: "Pending",
              },
              ...state.pharmacy,
            ]
          : state.pharmacy,
      labs:
        entry.labs.length > 0
          ? [
              {
                id: `LAB-${201 + state.labs.length}`,
                patient: entry.patient,
                tests: entry.labs,
                resultNote: "Dispatched from EMR",
                status: "Ordered",
              },
              ...state.labs,
            ]
          : state.labs,
      callbacks:
        followUpLabel && followUpLabel !== "None"
          ? [
              {
                id: `CB-${Date.now()}`,
                name: visit?.patient ?? entry.patient,
                phone: visit?.phone ?? "—",
                type: "Follow-Up",
                reason: `Follow-up review: ${entry.assessment}`,
                due: `In ${followUpLabel}`,
                status: "Pending",
              },
              ...state.callbacks,
            ]
          : state.callbacks,
      bills: shouldAutoBill
        ? [
            {
              id: `${state.clinic.invoicePrefix}${1001 + state.bills.length}`,
              date: `Today ${nowLabel}`,
              patient: visit?.patient ?? entry.patient,
              items: [
                "OPD Consult",
                entry.meds.length > 0 ? `${entry.meds.length} Rx` : "",
                entry.labs.length > 0 ? `${entry.labs.length} Labs` : "",
              ]
                .filter(Boolean)
                .join(" + "),
              amount: totalBillAmount,
              mode: "Pending",
            },
            ...state.bills,
          ]
        : state.bills,
    },
  };
}
