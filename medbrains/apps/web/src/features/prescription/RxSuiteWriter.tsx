import { Box, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useAuthStore, useHasPermission } from "@medbrains/stores";
import {
  type CreatePrescriptionRequest,
  P,
  type PrescriptionTemplate,
  type PrescriptionWithItems,
  type RxOrderMode,
  type UpdatePrescriptionRequest,
} from "@medbrains/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useDictatedRxStore } from "@/components/Clinical/dictation/dictated-rx-store";
import { DoctorSearchSelect } from "@/components/DoctorSearchSelect";
import { Alert, Card, Checkbox, SegmentedControl } from "@/components/ui";
import { nextCheckState } from "@/lib/advisoryCheck";
import { todayDateString } from "@/lib/date-utils";
import { ckbService } from "@/services/ckb.service";
import { clinicalSupportService } from "@/services/clinicalSupport.service";
import { matchDrugAllergy } from "@/utils/allergyMatch";
import { DictatedPicks } from "./DictatedPicks";
import { dictatedToRx } from "./dictatedRx";
import classes from "./prescription.module.scss";
import { RxDoctor, type RxSafety } from "./RxDoctor";
import { RxPrint } from "./RxPrint";
import { RxRefillTerms } from "./RxRefillTerms";
import { catalogToFormulary, prescriptionItemsToRx, rxItemsToInput } from "./rxAdapter";
import { type FormularyDrug, maxDoseExceeded, type RxItem } from "./rxModel";
import { NO_REFILLS, type RefillTerms, refillRequest } from "./rxRefills";
import { stewardshipCovers } from "./rxStewardship";
import { type SafetyAnswers, type SafetyIssue, SafetyOverrideModal } from "./SafetyOverrideModal";
import { useLastPrescription } from "./useLastPrescription";

interface Props {
  encounterId: string;
  patientId?: string;
  prescriptions: PrescriptionWithItems[];
  canUpdate: boolean;
  onSave: (data: CreatePrescriptionRequest) => void;
  /** Reserved for editing a saved Rx (not wired in the writer; sign/edit live in the sign-off queue). */
  onUpdate?: (prescriptionId: string, data: UpdatePrescriptionRequest) => void;
  isSaving?: boolean;
  isUpdating?: boolean;
  onPrint?: (rx: PrescriptionWithItems) => void;
  patientName: string;
  uhid: string;
  allergies?: string[];
  /** "nurse" → nurse-draft mode (Rx-only items route to MD). */
  prescriber?: "doctor" | "nurse";
  /** Ask for refills and an expiry (outpatient prescriptions). */
  withRefillTerms?: boolean;
}

/** Lines that may never be refilled: Schedule X (incl. NDPS) and H1. */
function controlledNames(items: RxItem[], formularyById: Record<string, FormularyDrug>): string[] {
  return items
    .filter((it) => {
      const d = formularyById[it.id];
      return d?.controlled || d?.schedule === "X" || d?.schedule === "H1";
    })
    .map((it) => it.name);
}

const EMPTY_SAFETY: RxSafety = {
  interactions: [],
  allergy_conflicts: [],
  weight_alerts: [],
  renal_alerts: [],
  hepatic_alerts: [],
  ingredient_alerts: [],
  pregnancy_alerts: [],
  conclusion: { severity: "clear", summary: "", recommendation: "", issue_count: 0 },
};

/**
 * Embeddable, backend-wired prescription writer — the rx-suite composer + live
 * safety rail, mapped onto the existing `createPrescription` contract via
 * `rxAdapter`. Pure composer: history + signing live in the OPD views and the
 * doctor sign-off queue, not inline here. Scoped under `.suite`.
 */
export function RxSuiteWriter({
  encounterId,
  prescriptions,
  canUpdate,
  onSave,
  isSaving,
  patientId,
  patientName,
  uhid,
  allergies = [],
  prescriber = "doctor",
  withRefillTerms = false,
}: Props) {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  // Print is permission-gated (doctors/admin), not tied to the nurse/doctor toggle.
  const canPrint = useHasPermission(P.OPD.VISIT_UPDATE);
  const [safety, setSafety] = useState<RxSafety>(EMPTY_SAFETY);
  const [safetyUnavailable, setSafetyUnavailable] = useState(false);
  const [currentItems, setCurrentItems] = useState<RxItem[]>([]);
  const [printOpen, printDisc] = useDisclosure(false);
  const [orderMode, setOrderMode] = useState<RxOrderMode>("written");
  const [orderingDoctorId, setOrderingDoctorId] = useState("");
  const [readBack, setReadBack] = useState(false);
  const [pendingItems, setPendingItems] = useState<RxItem[] | null>(null);
  const [overrideIssues, setOverrideIssues] = useState<SafetyIssue[]>([]);
  const isVerbal = prescriber === "nurse" && orderMode !== "written";
  const askRefills = withRefillTerms && prescriber === "doctor";
  const [refillTerms, setRefillTerms] = useState<RefillTerms>(NO_REFILLS);
  const today = todayDateString();
  // A controlled line on the pad means no refills, whatever was typed first.
  const refillable = (terms: RefillTerms, items: RxItem[]) =>
    controlledNames(items, formularyById).length > 0 ? { ...terms, refills: 0 } : terms;

  const { data: catalog = [], isLoading: catalogLoading } = useQuery({
    queryKey: ["pharmacy-catalog"],
    queryFn: () => clinicalSupportService.listPharmacyCatalog(),
    staleTime: 300_000,
  });

  const { data: templates = [] } = useQuery({
    queryKey: ["prescription-templates"],
    queryFn: () => clinicalSupportService.listPrescriptionTemplates(),
    enabled: canUpdate,
    staleTime: 300_000,
  });

  const saveTemplateMutation = useMutation({
    mutationFn: (data: { name: string; items: RxItem[] }) =>
      clinicalSupportService.createPrescriptionTemplate({
        name: data.name,
        is_shared: false,
        items: rxItemsToInput(data.items),
      }),
    onSuccess: (_r, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["prescription-templates"] });
      notifications.show({
        title: "Saved order set",
        message: `"${vars.name}" saved`,
        color: "success",
      });
    },
  });

  // Reserve antibiotics this patient already has a live stewardship request
  // for need no new indication. If this cannot be read, the writer asks anyway.
  const { data: liveStewardship = [] } = useQuery({
    queryKey: ["live-stewardship-requests", patientId],
    queryFn: () => clinicalSupportService.listLiveStewardshipRequests(patientId ?? ""),
    enabled: canUpdate && Boolean(patientId),
    staleTime: 60_000,
  });

  // Drugs found by the server-side search, beyond the first hundred loaded:
  // the safety checks below look drugs up here, so a picked one must be in it.
  const [foundDrugs, setFoundDrugs] = useState<FormularyDrug[]>([]);
  const formulary = useMemo<FormularyDrug[]>(() => {
    const loaded = catalogToFormulary(catalog);
    const ids = new Set(loaded.map((d) => d.id));
    return [...loaded, ...foundDrugs.filter((d) => !ids.has(d.id))];
  }, [catalog, foundDrugs]);
  const formularyById = useMemo(
    () => Object.fromEntries(formulary.map((d) => [d.id, d])),
    [formulary],
  );

  // NLEM (government-essential) generics — tag essential drugs in the chart so
  // the prescriber prefers the generic / Jan Aushadhi equivalent.
  const { data: nlemList = [] } = useQuery({
    queryKey: ["ckb-nlem-generics"],
    queryFn: () => ckbService.listNlemGenerics(),
    staleTime: 600_000,
  });
  const nlemGenerics = useMemo(() => new Set(nlemList), [nlemList]);
  const lastRx = useLastPrescription({
    patientId,
    encounterId,
    catalog,
    formularyById,
    allergies,
    enabled: canUpdate && prescriber === "doctor",
  });

  // Medicines accepted from a dictation: loaded only when the doctor asks,
  // then prescribed through the same checks as any other line.
  const dictatedMedicines = useDictatedRxStore((s) => s.byEncounter[encounterId]);
  // The doctor's picks for dictated names the formulary could not settle.
  const [dictatedPicks, setDictatedPicks] = useState<Record<number, FormularyDrug>>({});
  const clearDictated = useDictatedRxStore((s) => s.clear);
  const dictated = useMemo(
    () =>
      dictatedMedicines && prescriber === "doctor"
        ? dictatedToRx(dictatedMedicines, formulary, dictatedPicks)
        : null,
    [dictatedMedicines, formulary, prescriber, dictatedPicks],
  );
  const dictatedForPad = useMemo(
    () =>
      dictated
        ? {
            items: dictated.items,
            waiting: dictated.picks.map((p) => p.medicine.name),
            // Spent once every dictated medicine is on the pad.
            onLoaded: () => {
              if (dictated.picks.length > 0) return;
              clearDictated(encounterId);
              setDictatedPicks({});
            },
          }
        : null,
    [dictated, clearDictated, encounterId],
  );

  const templateToItems = (tpl: PrescriptionTemplate): RxItem[] =>
    prescriptionItemsToRx(tpl.items, formularyById);

  // Catalog ids already prescribed on this visit → warn (don't block) on re-add.
  const priorDrugIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of prescriptions) {
      for (const it of p.items) if (it.catalog_item_id) ids.add(it.catalog_item_id);
    }
    return [...ids];
  }, [prescriptions]);

  const runSafety = async (items: RxItem[]) => {
    const apply = (next: { findings: RxSafety; unavailable: boolean }) => {
      setSafety(next.findings);
      setSafetyUnavailable(next.unavailable);
    };
    if (items.length === 0) {
      apply(nextCheckState({ type: "reset" }, EMPTY_SAFETY));
      return;
    }
    try {
      const alerts = await clinicalSupportService.checkDrugSafety({
        drug_names: items.map((i) => i.name),
        patient_id: patientId,
        items: rxItemsToInput(items).map((i) => ({
          drug_name: i.drug_name,
          dosage: i.dosage,
          frequency: i.frequency,
          catalog_item_id: i.catalog_item_id,
        })),
      });
      apply(nextCheckState({ type: "checked", findings: alerts }, EMPTY_SAFETY));
    } catch {
      // Never block prescribing on a safety-service hiccup, but do not leave
      // the previous drug list's verdict on screen either — it would read as
      // if these drugs had been checked. Clear it and say so; the server
      // re-checks allergies and serious interactions at save regardless.
      apply(nextCheckState({ type: "failed" }, EMPTY_SAFETY));
    }
  };

  const handleItemsChange = (items: RxItem[]) => {
    setCurrentItems(items);
    void runSafety(items);
  };

  const doSave = (
    items: RxItem[],
    overrides?: {
      dose?: string;
      allergy?: string;
      interaction?: string;
      duplicate?: string;
      nonFormulary?: string;
      indication?: string;
    },
  ) => {
    onSave({
      items: rxItemsToInput(items),
      ...(overrides?.dose ? { dose_override_reason: overrides.dose } : {}),
      ...(overrides?.allergy ? { allergy_override_reason: overrides.allergy } : {}),
      ...(overrides?.interaction ? { interaction_override_reason: overrides.interaction } : {}),
      ...(overrides?.duplicate ? { duplicate_override_reason: overrides.duplicate } : {}),
      ...(overrides?.nonFormulary ? { non_formulary_reason: overrides.nonFormulary } : {}),
      ...(overrides?.indication ? { stewardship_indication: overrides.indication } : {}),
      ...(askRefills ? refillRequest(refillable(refillTerms, items), today) : {}),
      ...(isVerbal
        ? {
            order_mode: orderMode,
            ordering_doctor_id: orderingDoctorId,
            read_back_confirmed: readBack,
          }
        : {}),
    });
    setSafety(EMPTY_SAFETY);
    setReadBack(false);
    setRefillTerms(NO_REFILLS);
  };

  // Safety guards checked at save: a documented drug allergy (sentinel event)
  // and a daily dose over the catalogue max. Both warn-and-acknowledge; the
  // server re-checks each independently as a backstop.
  const safetyIssues = (items: RxItem[]): SafetyIssue[] => {
    const issues: SafetyIssue[] = [];
    for (const it of items) {
      const conflict = allergies
        .map((a) => ({ allergen: a, hit: matchDrugAllergy(it.name, a) }))
        .find((c) => c.hit !== null);
      if (conflict) {
        issues.push({
          kind: "allergy",
          name: it.name,
          detail: `Documented allergy: ${conflict.allergen}${conflict.hit?.cross ? ` (cross-reactive ${conflict.hit.class})` : ""}`,
        });
      }
      const drug = formularyById[it.id];
      const hit = drug ? maxDoseExceeded(it, drug) : null;
      if (hit) issues.push({ kind: "dose", name: it.name, detail: hit.totalLabel });
      // Antimicrobial stewardship and the formulary: the server holds both.
      if (drug?.aware === "Reserve" && !stewardshipCovers(drug, liveStewardship)) {
        issues.push({
          kind: "reserve_antibiotic",
          name: it.name,
          detail: "Last-resort antibiotic — dispensed once a stewardship request is approved",
        });
      }
      if (drug?.nonFormulary) {
        issues.push({
          kind: "non_formulary",
          name: it.name,
          detail: "Not on the hospital formulary",
        });
      }
    }
    // Serious drug-drug interactions come from the live safety service; the
    // server re-checks them independently at save as a backstop.
    for (const ix of safety.interactions) {
      if (ix.severity === "major" || ix.severity === "contraindicated") {
        issues.push({
          kind: "interaction",
          name: `${ix.drug_a} × ${ix.drug_b}`,
          detail: `${ix.severity} — ${ix.description}`,
        });
      }
    }
    // Therapeutic duplication: two catalogued lines sharing an active
    // ingredient (salt). The server re-checks against the catalogue at save.
    const bySalt = new Map<string, string[]>();
    for (const it of items) {
      const salt = formularyById[it.id]?.salt?.trim().toLowerCase();
      if (!salt) continue;
      const names = bySalt.get(salt) ?? [];
      names.push(it.name);
      bySalt.set(salt, names);
    }
    for (const names of bySalt.values()) {
      if (names.length > 1) {
        issues.push({
          kind: "duplicate",
          name: names.join(" + "),
          detail: "Same active ingredient on multiple lines",
        });
      }
    }
    return issues;
  };

  const handleSave = (items: RxItem[]) => {
    if (!canUpdate || items.length === 0) return;
    if (isVerbal && (!orderingDoctorId || !readBack)) {
      notifications.show({
        title: "Verbal order incomplete",
        message: "Select the ordering doctor and confirm read-back before saving.",
        color: "warning",
      });
      return;
    }
    const issues = safetyIssues(items);
    if (issues.length > 0) {
      setPendingItems(items);
      setOverrideIssues(issues);
      return;
    }
    doSave(items);
  };

  const confirmOverride = ({ reason, indication }: SafetyAnswers) => {
    if (pendingItems) {
      const has = (kind: SafetyIssue["kind"]) => overrideIssues.some((i) => i.kind === kind);
      doSave(pendingItems, {
        dose: has("dose") ? reason : undefined,
        allergy: has("allergy") ? reason : undefined,
        interaction: has("interaction") ? reason : undefined,
        duplicate: has("duplicate") ? reason : undefined,
        nonFormulary: has("non_formulary") ? reason : undefined,
        indication: has("reserve_antibiotic") ? indication : undefined,
      });
    }
    setPendingItems(null);
    setOverrideIssues([]);
  };

  const signer = {
    name: user?.full_name ?? "Prescriber",
    reg: user?.role ? `${user.role.replace(/_/g, " ")}` : "",
    nurseName: user?.full_name ?? "Nurse",
    nurseReg: "Nursing",
  };

  return (
    <Box className={classes.suite}>
      {prescriber === "nurse" && (
        <Card padding="sm" mb="sm">
          <Stack gap="xs">
            <Text size="sm" fw={600}>
              Order type
            </Text>
            <SegmentedControl
              value={orderMode}
              onChange={(v) => setOrderMode(v as RxOrderMode)}
              data={[
                { label: "Written", value: "written" },
                { label: "Verbal", value: "verbal" },
                { label: "Telephone", value: "telephone" },
              ]}
            />
            {isVerbal && (
              <>
                <DoctorSearchSelect
                  label="Ordering doctor"
                  value={orderingDoctorId}
                  onChange={setOrderingDoctorId}
                  required
                />
                <Checkbox
                  label="I read the order back to the doctor and they confirmed it"
                  checked={readBack}
                  onChange={(e) => setReadBack(e.currentTarget.checked)}
                />
                <Text size="xs" c="dimmed">
                  The order is recorded under the doctor and routed to them to countersign within 24
                  hours.
                </Text>
              </>
            )}
          </Stack>
        </Card>
      )}
      {safetyUnavailable && (
        <Alert tone="warning" title="Interaction check unavailable">
          The drug-safety service could not be reached, so these drugs have not been screened for
          interactions. Documented allergies and dose limits are still checked, and the server
          re-checks both at save.
        </Alert>
      )}
      {askRefills && (
        <RxRefillTerms
          value={refillTerms}
          onChange={setRefillTerms}
          today={today}
          controlled={controlledNames(currentItems, formularyById)}
        />
      )}
      {dictated && (
        <DictatedPicks
          picks={dictated.picks}
          onPick={(index, drug) => {
            const picked = formularyById[drug.id] ?? catalogToFormulary([drug])[0];
            if (picked) setDictatedPicks((all) => ({ ...all, [index]: picked }));
          }}
        />
      )}
      <RxDoctor
        formulary={formulary}
        formularyLoading={catalogLoading}
        onDrugFound={(drug) =>
          setFoundDrugs((prev) => (prev.some((d) => d.id === drug.id) ? prev : [...prev, drug]))
        }
        formularyById={formularyById}
        nlemGenerics={nlemGenerics}
        initialItems={[]}
        patientName={patientName}
        patientAllergies={allergies}
        prescriber={prescriber}
        canSave={canUpdate}
        saving={Boolean(isSaving)}
        editing={false}
        safety={safety}
        signer={signer}
        templates={templates}
        templateToItems={templateToItems}
        lastRx={lastRx}
        dictated={dictatedForPad}
        onSaveTemplate={(name, items) => saveTemplateMutation.mutate({ name, items })}
        priorDrugIds={priorDrugIds}
        onItemsChange={handleItemsChange}
        onPrint={canPrint ? printDisc.open : undefined}
        onSave={handleSave}
      />
      <RxPrint
        opened={printOpen}
        onClose={printDisc.close}
        encounterId={encounterId}
        items={currentItems}
        formularyById={formularyById}
        patientName={patientName}
        uhid={uhid}
      />
      <SafetyOverrideModal
        opened={pendingItems !== null}
        issues={overrideIssues}
        saving={Boolean(isSaving)}
        onConfirm={confirmOverride}
        onClose={() => {
          setPendingItems(null);
          setOverrideIssues([]);
        }}
      />
    </Box>
  );
}
