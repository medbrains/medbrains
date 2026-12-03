import type { PrescriptionHistoryItem } from "@medbrains/types";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import type { RxSafety } from "./RxDoctor";
import type { FormularyDrug, RxItem } from "./rxModel";
import { type LastRxState, pickLastPrescription } from "./useLastPrescription";

/**
 * Repeat previous prescription (OPD redesign decision 7): the last OPD prescription by any
 * doctor, labelled who and when, copied whole or picked, every line through the writer's checks.
 */
vi.mock("@/services/clinicalSupport.service", () => ({
  clinicalSupportService: { listPharmacyCatalog: vi.fn(async () => []) },
}));

const { RxDoctor } = await import("./RxDoctor");
const { RepeatLastRx } = await import("./RepeatLastRx");

const drug = (id: string, name: string, extra = {}) =>
  ({ id, name, form: "Tab", brands: [name], kind: "rx", ...extra }) as FormularyDrug;
const FORMULARY = {
  metf: drug("metf", "Metformin"),
  amox: drug("amox", "Amoxicillin"),
  amlo: drug("amlo", "Amlodipine"),
  // Controlled: NDPS (the adapter maps it to X + controlled), Schedule X, Schedule H1.
  morph: drug("morph", "Morphine", { schedule: "X", controlled: true }),
  mph: drug("mph", "Methylphenidate", { schedule: "X" }),
  zolp: drug("zolp", "Zolpidem", { schedule: "H1" }),
};
const line = (id: string, drug_name: string) => ({ id, drug_name, catalog_item_id: id, ...DOSE });
const DOSE = { dosage: "500 mg", frequency: "BD", duration: "30 days", instructions: null };
const lines = Object.values(FORMULARY).map((d) => line(d.id, d.name));
const HISTORY = [
  {
    prescription: { encounter_id: "nov" },
    items: lines,
    encounter_date: "2026-11-12",
    doctor_name: "Iyer",
  },
] as unknown as PrescriptionHistoryItem[];
const CATALOG = Object.keys(FORMULARY).map((id) => ({ id, is_active: true })) as never[];

/** The state for a patient allergic to penicillin, whose last Rx was written by Dr. Iyer. */
function readyState(): LastRxState {
  const last = pickLastPrescription(HISTORY, "today", CATALOG, FORMULARY, ["Penicillin"]);
  if (!last) throw new Error("fixture has a last prescription");
  return { status: "ready", last };
}

const ALERTS = ["interactions", "allergy_conflicts", "weight_alerts", "renal_alerts"] as const;
const MORE = ["hepatic_alerts", "ingredient_alerts", "pregnancy_alerts"] as const;
const SAFETY = {
  ...Object.fromEntries([...ALERTS, ...MORE].map((k) => [k, []])),
  conclusion: { severity: "clear", summary: "", recommendation: "", issue_count: 0 },
} as unknown as RxSafety;

/** The writer with the repeat card; returns the spy the safety checks hang off. */
function renderWriter() {
  const onItemsChange = vi.fn<(items: RxItem[]) => void>();
  const signer = { name: "Dr Desk", reg: "doctor", nurseName: "Nurse", nurseReg: "Nursing" };
  render(
    <RxDoctor
      {...{ formularyById: FORMULARY, nlemGenerics: new Set<string>(), signer, safety: SAFETY }}
      formulary={Object.values(FORMULARY)}
      formularyLoading={false}
      initialItems={[]}
      patientName="Repeat Patient"
      patientAllergies={["Penicillin"]}
      prescriber="doctor"
      canSave
      saving={false}
      editing={false}
      templates={[]}
      templateToItems={() => []}
      onSaveTemplate={() => {}}
      lastRx={readyState()}
      onItemsChange={onItemsChange}
      onSave={() => {}}
    />,
  );
  return onItemsChange;
}

describe("repeat previous prescription", () => {
  it("repeat all puts the safe lines, labelled with any doctor, through the check path", async () => {
    const onItemsChange = renderWriter();
    expect(screen.getByText(/Last Rx · Dr\. Iyer · /)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Repeat all" }));
    const items = onItemsChange.mock.calls.at(-1)?.[0] ?? [];
    expect(items.map((i) => i.name)).toEqual(["Metformin", "Amlodipine"]);
    expect(items[0]).toMatchObject({ strength: "500 mg", days: 30 });
    expect(items[0]?.doses).toHaveLength(2);
  });

  it("flags a line the patient is allergic to and never adds it", async () => {
    const onItemsChange = renderWriter();
    expect(screen.getByText(/Amoxicillin: not repeated\. Allergy: Penicillin/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Repeat all" }));
    const items = onItemsChange.mock.calls.flatMap((c) => c[0]);
    expect(items.some((i) => i.name === "Amoxicillin")).toBe(false);
  });

  it("adds only the lines the doctor picks", async () => {
    const onItemsChange = renderWriter();
    await userEvent.click(screen.getByRole("button", { name: "Pick" }));
    await userEvent.click(screen.getByLabelText(/Amlodipine/));
    await userEvent.click(screen.getByRole("button", { name: "Add 1 selected" }));
    expect(onItemsChange.mock.calls.at(-1)?.[0].map((i) => i.name)).toEqual(["Amlodipine"]);
  });

  it("repeat all skips Schedule X, H1 and NDPS lines and says why in words", async () => {
    const onItemsChange = renderWriter();
    expect(
      screen.getByText(
        "Morphine 500 mg: not repeated. Controlled drug (NDPS): prescribe it fresh.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Methylphenidate 500 mg: not repeated\. Schedule X:/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Zolpidem 500 mg: not repeated\. Schedule H1:/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Repeat all" }));
    const names = onItemsChange.mock.calls.flatMap((c) => c[0]).map((i) => i.name);
    expect(names).not.toContain("Morphine");
    expect(names).not.toContain("Methylphenidate");
    expect(names).not.toContain("Zolpidem");
  });

  it("lets the doctor pick a controlled line deliberately, marked as a fresh prescription", async () => {
    const onItemsChange = renderWriter();
    await userEvent.click(screen.getByRole("button", { name: "Pick" }));
    expect(screen.getByText("Controlled drug (NDPS) · fresh prescription")).toBeInTheDocument();
    expect(screen.getByText("Schedule H1 · fresh prescription")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/Morphine/));
    await userEvent.click(screen.getByLabelText(/Metformin/));
    await userEvent.click(screen.getByRole("button", { name: "Add 2 selected" }));
    const names = onItemsChange.mock.calls.at(-1)?.[0].map((i) => i.name);
    expect(names).toEqual(["Metformin", "Morphine"]);
  });

  it("says plainly when there is no earlier OPD prescription", () => {
    render(<RepeatLastRx state={{ status: "none" }} onRepeat={() => {}} />);
    expect(screen.getByText("No earlier OPD prescription for this patient.")).toBeInTheDocument();
  });

  it("shows a failed read as a failure with retry, never as no prescription", async () => {
    const retry = vi.fn();
    render(
      <RepeatLastRx
        state={{ status: "error", error: new Error("503"), retry }}
        onRepeat={() => {}}
      />,
    );
    expect(screen.getByText("Last prescription didn't load")).toBeInTheDocument();
    expect(screen.queryByText(/No earlier OPD prescription/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(retry).toHaveBeenCalled();
  });
});
