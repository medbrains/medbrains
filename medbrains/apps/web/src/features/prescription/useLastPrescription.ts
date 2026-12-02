import { useHasPermission } from "@medbrains/stores";
import { P, type PharmacyCatalog, type PrescriptionHistoryItem } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { opdService } from "@/services/opd.service";
import { matchDrugAllergy } from "@/utils/allergyMatch";
import { prescriptionItemsToRx } from "./rxAdapter";
import { controlledLabel } from "./rxControlled";
import { type FormularyDrug, maxDoseExceeded, type RxItem } from "./rxModel";

export interface LastPrescription {
  /** "Dr. Rao · 12 Nov 2026" — who wrote what the doctor is about to repeat, and when. */
  label: string;
  /** Lines safe to copy as written. */
  items: RxItem[];
  /**
   * Item id to why it is controlled ("Schedule X"), for lines Repeat all must skip: NDPS,
   * Schedule X and H1 need a deliberate, fresh prescription. Pick may still add them.
   */
  controlled: Record<string, string>;
  /** Lines that are not copied at all: out of the formulary, an allergy, or over the max dose. */
  held: { name: string; reason: string }[];
}

export type LastRxState =
  | { status: "loading" }
  | { status: "error"; error: unknown; retry: () => void }
  | { status: "none" }
  | { status: "ready"; last: LastPrescription };

/**
 * Why a copied line must not go onto today's pad, or null when it may. The allergy and dose
 * tests are the ones the writer runs at save, run here first so a repeat never quietly carries
 * a drug the patient has since been found allergic to, or a dose nobody can read.
 */
function holdReason(item: RxItem, drug: FormularyDrug | undefined, allergies: readonly string[]) {
  if (!drug) return "Not in the formulary";
  // A frequency the writer cannot read would copy as no doses at all; say so instead.
  if (!item.sos && item.doses.length === 0) return "Dose times could not be read; add it by hand";
  for (const allergen of allergies) {
    const hit = matchDrugAllergy(item.name, allergen);
    if (hit) return `Allergy: ${allergen}${hit.cross ? ` (cross-reactive ${hit.class})` : ""}`;
  }
  const over = maxDoseExceeded(item, drug);
  return over ? `Dose over the daily maximum: ${over.totalLabel}` : null;
}

/**
 * The patient's most recent prescription from another OPD visit, by any doctor, split into lines
 * to copy and lines held back with a reason. It loads like an order set: the doctor still
 * reviews it, the safety rail re-runs, and the server re-checks at save.
 */
export function pickLastPrescription(
  history: readonly PrescriptionHistoryItem[],
  encounterId: string,
  catalog: readonly PharmacyCatalog[],
  formularyById: Record<string, FormularyDrug>,
  allergies: readonly string[] = [],
): LastPrescription | null {
  // History comes newest first; lines edited away never arrive (active lines only).
  const last = history.find(
    (h) => h.prescription.encounter_id !== encounterId && h.items.length > 0,
  );
  if (!last) return null;
  const active = new Set(catalog.filter((c) => c.is_active).map((c) => c.id));
  const rx = prescriptionItemsToRx(last.items, formularyById);
  const items: RxItem[] = [];
  const held: LastPrescription["held"] = [];
  const controlled: LastPrescription["controlled"] = {};
  rx.forEach((item, i) => {
    const catalogId = last.items[i]?.catalog_item_id;
    const drug = catalogId && active.has(catalogId) ? formularyById[catalogId] : undefined;
    const reason = holdReason(item, drug, allergies);
    const ctl = reason ? null : controlledLabel(drug);
    if (reason) held.push({ name: item.name, reason });
    else items.push(item);
    if (ctl) controlled[item.id] = ctl;
  });
  const date = new Date(last.encounter_date).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const label = last.doctor_name ? `Dr. ${last.doctor_name} · ${date}` : date;
  return { label, items, held, controlled };
}

interface LastRxOptions {
  patientId: string | undefined;
  encounterId: string;
  catalog: readonly PharmacyCatalog[];
  formularyById: Record<string, FormularyDrug>;
  allergies: readonly string[];
  /** The caller may write a prescription; without it nothing is fetched. */
  enabled: boolean;
}

/**
 * The last prescription as a screen state: loading, failed (with retry), none, or ready. Null
 * when the user may not repeat or may not read the history, so no fetch is made. A failed read
 * is never reported as "none": an outage is not a fact about the patient.
 */
export function useLastPrescription(opts: LastRxOptions): LastRxState | null {
  const { patientId, encounterId, catalog, formularyById, allergies, enabled } = opts;
  // The history endpoint requires patients.view; don't ask without it.
  const canRead = useHasPermission(P.PATIENTS.VIEW);
  const allowed = enabled && canRead && Boolean(patientId);
  const { data, error, refetch } = useQuery({
    queryKey: ["patient-prescriptions", patientId],
    queryFn: () => opdService.listPatientPrescriptions(patientId ?? ""),
    enabled: allowed,
  });
  const last = useMemo(
    () => data && pickLastPrescription(data, encounterId, catalog, formularyById, allergies),
    [data, encounterId, catalog, formularyById, allergies],
  );
  if (!allowed) return null;
  if (data === undefined && error) return { status: "error", error, retry: () => void refetch() };
  if (last === undefined) return { status: "loading" };
  return last ? { status: "ready", last } : { status: "none" };
}
