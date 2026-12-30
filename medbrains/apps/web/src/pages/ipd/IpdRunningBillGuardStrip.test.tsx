import { MantineProvider } from "@mantine/core";
import type { BillingSummaryResponse, EstimatedCostResponse, Receipt } from "@medbrains/types";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  evaluateRunningBillStatus,
  IpdRunningBillGuardStrip,
  sumAdvanceReceipts,
} from "./IpdRunningBillGuardStrip";

describe("IpdRunningBillGuardStrip & deterministic running-bill evaluator", () => {
  afterEach(() => cleanup());

  it("classifies covered, deposit_low, leakage_warning, and threshold_exceeded accurately", () => {
    expect(sumAdvanceReceipts(null)).toBe(0);
    expect(
      sumAdvanceReceipts([
        { amount: "15000.5" },
        { amount: "bad" },
        { amount: "5000" },
      ] as Receipt[]),
    ).toBe(20000.5);

    expect(evaluateRunningBillStatus({ totalCharges: 20000, totalAdvances: 20000 }).status).toBe(
      "covered",
    );
    expect(evaluateRunningBillStatus({ totalCharges: 50000, totalAdvances: 20000 }).status).toBe(
      "deposit_low",
    );
    expect(
      evaluateRunningBillStatus({
        totalCharges: 10000,
        totalAdvances: 10000,
        estimatedTotal: 40000,
      }).status,
    ).toBe("leakage_warning");
    expect(
      evaluateRunningBillStatus({
        totalCharges: 120000,
        totalAdvances: 50000,
        alertThreshold: 100000,
      }).status,
    ).toBe("threshold_exceeded");
  });

  it("renders null without data, healthy strip when covered, and warning/danger alerts when breached", () => {
    const { container, rerender } = render(
      <MantineProvider>
        <IpdRunningBillGuardStrip />
      </MantineProvider>,
    );
    expect(container.querySelector("p")).toBeNull();

    rerender(
      <MantineProvider>
        <IpdRunningBillGuardStrip
          billing={
            { total_charges: 40000, charges_by_dept: [] } as unknown as BillingSummaryResponse
          }
          advances={[{ amount: "40000" }] as Receipt[]}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("Covered")).toBeTruthy();
    expect(screen.getByText("100%")).toBeTruthy();

    rerender(
      <MantineProvider>
        <IpdRunningBillGuardStrip
          billing={
            { total_charges: 120000, charges_by_dept: [] } as unknown as BillingSummaryResponse
          }
          cost={{ total_estimated: 125000 } as unknown as EstimatedCostResponse}
          advances={[{ amount: "20000" }] as Receipt[]}
          alertThreshold={100000}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("Threshold Exceeded")).toBeTruthy();
    expect(screen.getByText("100000.00")).toBeTruthy();
  });
});
