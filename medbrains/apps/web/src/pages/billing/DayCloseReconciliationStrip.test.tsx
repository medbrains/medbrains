import { MantineProvider } from "@mantine/core";
import type { DayEndClose } from "@medbrains/types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeDrawerSplit,
  DayCloseReconciliationStrip,
  DayCloseShiftMetaRow,
  summarizeDayClosePortfolio,
} from "./DayCloseReconciliationStrip";

const BASE_CLOSE: DayEndClose = {
  id: "dc-1",
  tenant_id: "t-1",
  close_date: "2026-12-21",
  cashier_id: "cashier-1",
  expected_cash: "1000.00",
  actual_cash: "1000.00",
  cash_difference: "0.00",
  total_card: "500.00",
  total_upi: "500.00",
  total_cheque: "0.00",
  total_bank_transfer: "0.00",
  total_insurance: "0.00",
  total_collected: "2000.00",
  invoices_count: 4,
  payments_count: 4,
  refunds_total: "0.00",
  advances_total: "0.00",
  status: "open",
  counter_id: "OPD-1",
  shift: "Morning",
  denominations: null,
  actual_card: "500.00",
  actual_upi: "500.00",
  card_difference: "0.00",
  upi_difference: "0.00",
  verification_notes: null,
  verified_by: null,
  verified_at: null,
  notes: null,
  created_at: "2026-12-21T10:00:00Z",
  updated_at: "2026-12-21T10:00:00Z",
};

/** Builds a DayEndClose fixture overriding fields on `BASE_CLOSE`. */
const makeClose = (overrides: Partial<DayEndClose> = {}): DayEndClose => ({
  ...BASE_CLOSE,
  ...overrides,
});

describe("DayCloseReconciliationStrip (Split-Tender & Variance Guard)", () => {
  afterEach(() => cleanup());

  it("summarizes portfolio risk and drawer split percentages", () => {
    expect(computeDrawerSplit({ cash: 0, card: -10, upi: Number.NaN })).toEqual({
      total: 0,
      cashPct: 0,
      cardPct: 0,
      upiPct: 0,
    });
    expect(computeDrawerSplit({ cash: 1000, card: 500, upi: 500 })).toEqual({
      total: 2000,
      cashPct: 50,
      cardPct: 25,
      upiPct: 25,
    });
    expect(
      summarizeDayClosePortfolio(
        [
          makeClose({ id: "1", cashier_id: "cashier-1", status: "open" }),
          makeClose({
            id: "2",
            cashier_id: "cashier-2",
            status: "discrepancy",
            cash_difference: "-150.00",
            upi_difference: "25.00",
          }),
          makeClose({ id: "3", cashier_id: "cashier-2", status: "verified" }),
        ],
        "cashier-1",
      ),
    ).toEqual({ openCount: 1, selfSubmittedOpenCount: 1, discrepancyCount: 1, netVariance: -125 });
  });

  it("renders null when empty, balanced badge, variance alert with split, and shift meta inputs", () => {
    const { container, rerender } = render(
      <MantineProvider>
        <DayCloseReconciliationStrip dayCloses={[]} />
      </MantineProvider>,
    );
    expect(container.querySelector("p")).toBeNull();

    rerender(
      <MantineProvider>
        <DayCloseReconciliationStrip
          dayCloses={[makeClose({ status: "verified" })]}
          viewerUserId="cashier-1"
        />
      </MantineProvider>,
    );
    expect(screen.getByText("Balanced")).toBeTruthy();

    const onDate = vi.fn();
    const onCounter = vi.fn();
    const onShift = vi.fn();
    rerender(
      <MantineProvider>
        <DayCloseReconciliationStrip
          dayCloses={[
            makeClose({ id: "1", cashier_id: "cashier-1", status: "open" }),
            makeClose({
              id: "2",
              cashier_id: "cashier-2",
              status: "discrepancy",
              cash_difference: "200.00",
            }),
          ]}
          viewerUserId="cashier-1"
          draftTender={{ cash: 600, card: 300, upi: 100 }}
        />
        <DayCloseShiftMetaRow
          closeDate="2026-12-21"
          counterId="OPD-1"
          shift="Morning"
          onCloseDateChange={onDate}
          onCounterIdChange={onCounter}
          onShiftChange={onShift}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("1 open")).toBeTruthy();
    expect(screen.getByText("1 variance")).toBeTruthy();
    expect(screen.getByText("1 awaiting 2nd verifier")).toBeTruthy();
    expect(screen.getByText(/Cash 60% · Card 30% · UPI 10%/)).toBeTruthy();
    expect(screen.getByText("Cashier shift variance requires supervisor review")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Close date"), { target: { value: "2026-12-22" } });
    fireEvent.change(screen.getByLabelText("Counter"), { target: { value: "OPD-2" } });
    fireEvent.change(screen.getByLabelText("Shift"), { target: { value: "Evening" } });
    expect(onDate).toHaveBeenCalledWith("2026-12-22");
    expect(onCounter).toHaveBeenCalledWith("OPD-2");
    expect(onShift).toHaveBeenCalledWith("Evening");
  });
});
