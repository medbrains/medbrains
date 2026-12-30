import { MantineProvider } from "@mantine/core";
import type { IpdDischargeChecklist } from "@medbrains/types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DischargeChecklistRows,
  getStatutoryDischargeNotice,
  IpdDischargeReadinessStrip,
  summarizeDischargeReadiness,
} from "./IpdDischargeReadinessStrip";

const BASE_ITEM: IpdDischargeChecklist = {
  id: "chk-1",
  tenant_id: "t-1",
  admission_id: "adm-1",
  item_code: "final_bill",
  item_label: "Final bill settled",
  status: "pending",
  completed_by: null,
  completed_at: null,
  sort_order: 1,
  created_at: "2026-12-22T09:00:00Z",
  updated_at: "2026-12-22T09:00:00Z",
};

/** Builds a discharge checklist item fixture with overrides. */
const makeItem = (overrides: Partial<IpdDischargeChecklist> = {}): IpdDischargeChecklist => ({
  ...BASE_ITEM,
  ...overrides,
});

describe("IpdDischargeReadinessStrip (NABH & Statutory Discharge Guard)", () => {
  afterEach(() => cleanup());

  it("summarizes checklist completion and returns statutory notices per discharge type", () => {
    expect(summarizeDischargeReadiness([]).total).toBe(0);
    const partial = summarizeDischargeReadiness([
      makeItem({ id: "1", item_label: "Final bill", status: "completed" }),
      makeItem({ id: "2", item_label: "Pharmacy return", status: "not_applicable" }),
      makeItem({ id: "3", item_label: "Discharge summary", status: "pending" }),
    ]);
    expect([partial.completed, partial.pending, partial.notApplicable, partial.readyPct]).toEqual([
      1, 1, 1, 50,
    ]);
    expect(partial.pendingLabels).toEqual(["Discharge summary"]);
    expect(summarizeDischargeReadiness([makeItem({ status: "not_applicable" })]).readyPct).toBe(
      100,
    );
    expect(getStatutoryDischargeNotice("normal")).toBeNull();
    expect(getStatutoryDischargeNotice("lama")?.title).toContain("LAMA");
    expect(getStatutoryDischargeNotice("dama")?.title).toContain("DAMA");
    expect(getStatutoryDischargeNotice("absconded")?.title).toContain("Absconded");
    expect(getStatutoryDischargeNotice("deceased")?.title).toContain("MCCD Form 4");
    expect(getStatutoryDischargeNotice("referred")?.tone).toBe("info");
  });

  it("renders readiness states, statutory alerts, and interactive checklist rows", () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <MantineProvider>
        <IpdDischargeReadinessStrip
          items={[]}
          canViewChecklist
          dischargeType="normal"
          summaryText=""
        />
        <DischargeChecklistRows items={[]} canUpdate isPending={false} onToggle={onToggle} />
      </MantineProvider>,
    );
    expect(screen.getByText("Checklist not started")).toBeTruthy();
    expect(screen.getByText("Summary note empty")).toBeTruthy();

    const fourPending = [
      makeItem({ id: "1", item_label: "Final bill", status: "pending" }),
      makeItem({ id: "2", item_label: "Pharmacy returns", status: "pending" }),
      makeItem({ id: "3", item_label: "Lab pending", status: "pending" }),
      makeItem({ id: "4", item_label: "Discharge medicines", status: "pending" }),
    ];
    rerender(
      <MantineProvider>
        <IpdDischargeReadinessStrip
          items={fourPending}
          canViewChecklist
          dischargeType="lama"
          summaryText="Explained risks to attender."
        />
        <DischargeChecklistRows
          items={[
            makeItem({ id: "c1", item_label: "Final bill", status: "completed" }),
            makeItem({ id: "c2", item_label: "Blood bank", status: "not_applicable" }),
            makeItem({ id: "c3", item_label: "Discharge Rx", status: "pending" }),
          ]}
          canUpdate
          isPending={false}
          onToggle={onToggle}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("4 pending (0%)")).toBeTruthy();
    expect(
      screen.getByText(/Pending items: Final bill, Pharmacy returns, Lab pending \+1 more/),
    ).toBeTruthy();
    expect(screen.getByText("LAMA Informed Refusal Documentation Required")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Discharge Rx"));
    expect(onToggle).toHaveBeenCalledWith("c3", "completed");
    fireEvent.click(screen.getByLabelText("Final bill"));
    expect(onToggle).toHaveBeenCalledWith("c1", "pending");

    rerender(
      <MantineProvider>
        <IpdDischargeReadinessStrip
          items={[makeItem({ id: "done", status: "completed" })]}
          canViewChecklist
          dischargeType="referred"
          summaryText="Stable for transfer."
        />
      </MantineProvider>,
    );
    expect(screen.getByText("Checklist ready (100%)")).toBeTruthy();
    expect(screen.getByText("Inter-Facility Transfer Summary Required")).toBeTruthy();
  });
});
