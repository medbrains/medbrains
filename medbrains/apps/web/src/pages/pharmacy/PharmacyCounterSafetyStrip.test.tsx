import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { classifyBasketCompliance, PharmacyCounterSafetyStrip } from "./PharmacyCounterSafetyStrip";
import { classifyBatchExpiry, posCheckoutBlocker } from "./pos-checkout";

describe("PharmacyCounterSafetyStrip (FEFO, Batch-Expiry & Schedule X/H1/NDPS guard)", () => {
  afterEach(() => cleanup());

  it("classifies Schedule X/NDPS, H1, H, FEFO shortages, expiry windows, and MRP violations", () => {
    const now = new Date("2026-12-21T00:00:00Z");
    expect(classifyBatchExpiry("2026-12-20", now)).toEqual({ status: "expired", daysLeft: -1 });
    expect(classifyBatchExpiry("2026-12-21", now)).toEqual({ status: "expired", daysLeft: 0 });
    expect(classifyBatchExpiry("2027-01-05", now)).toEqual({ status: "near_expiry", daysLeft: 15 });
    expect(classifyBatchExpiry("2027-06-01", now).status).toBe("ok");
    expect(classifyBatchExpiry("2028-02-29", new Date("2028-02-15T00:00:00Z")).daysLeft).toBe(14);
    expect(classifyBatchExpiry("2027-02-30", now)).toEqual({ status: "unknown", daysLeft: null });
    expect(classifyBatchExpiry("invalid", now)).toEqual({ status: "unknown", daysLeft: null });
    const lateUtc = new Date("2026-12-20T19:00:00Z");
    expect(classifyBatchExpiry("2026-12-21", lateUtc, "Asia/Tokyo").status).toBe("expired");
    expect(classifyBatchExpiry("2026-12-21", lateUtc, "Invalid/Zone").daysLeft).toBe(1);

    const res = classifyBasketCompliance(
      [
        {
          drugName: "Morphine 10mg",
          quantity: 2,
          unitPrice: 120,
          schedule: "X",
          isControlled: true,
        },
        {
          drugName: "Cefixime 200",
          quantity: 10,
          unitPrice: 15,
          schedule: "H1",
          stock: 5,
          mrp: 12,
          expiryDate: "2027-01-05",
        },
        {
          drugName: "Amoxicillin",
          quantity: 1,
          unitPrice: 10,
          schedule: "H",
          stock: 20,
          mrp: 10,
          expiryDate: "2026-12-01",
        },
        {
          drugName: "Paracetamol",
          quantity: 2,
          unitPrice: 5,
          stock: 50,
          mrp: 5,
          expiryDate: "2027-08-01",
        },
      ],
      now,
    );
    expect(res.controlledDrugs).toEqual(["Morphine 10mg"]);
    expect(res.h1RegisterDrugs).toEqual(["Cefixime 200"]);
    expect(res.scheduleHDrugs).toEqual(["Amoxicillin"]);
    expect(res.shortageDrugs).toEqual(["Cefixime 200 (10 req / 5 avail)"]);
    expect(res.mrpViolations).toEqual(["Cefixime 200 (> MRP 12.00)"]);
    expect(res.expiredDrugs).toEqual(["Amoxicillin (2026-12-01)"]);
    expect(res.nearExpiryDrugs).toEqual(["Cefixime 200 (15d left)"]);

    expect(
      posCheckoutBlocker({
        canEditAmounts: true,
        allergyBlocked: false,
        safetyBlocked: false,
        lines: [{ drugName: "Old Syrup", quantity: 1, unitPrice: 50, expiryDate: "2020-01-01" }],
      }),
    ).toContain("batch expired on 2020-01-01");
  });

  it("renders null for empty basket and displays hard locks + FEFO expiry/MRP alerts", () => {
    const { container, rerender } = render(
      <MantineProvider>
        <PharmacyCounterSafetyStrip lines={[]} />
      </MantineProvider>,
    );
    expect(container.querySelector("p")).toBeNull();

    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    rerender(
      <MantineProvider>
        <PharmacyCounterSafetyStrip
          lines={[
            {
              drugName: "Alprazolam 0.5mg",
              quantity: 10,
              unitPrice: 50,
              schedule: "X",
              stock: 2,
              mrp: 40,
            },
            {
              drugName: "Meropenem 1g",
              quantity: 1,
              unitPrice: 800,
              schedule: "H1",
              stock: 5,
              expiryDate: soon,
            },
            {
              drugName: "Azithromycin",
              quantity: 1,
              unitPrice: 90,
              schedule: "H",
              stock: 10,
              expiryDate: "2020-01-01",
            },
          ]}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("FEFO Auto-Batch")).toBeTruthy();
    expect(screen.getByText("Schedule H1 Register (1)")).toBeTruthy();
    expect(screen.getByText("Schedule H Rx (1)")).toBeTruthy();
    expect(screen.getByText("Near Expiry (1)")).toBeTruthy();
    expect(screen.getByText("Controlled Substance Hard Lock (Schedule X / NDPS)")).toBeTruthy();
    expect(screen.getByText("Expired Batch Hard Block")).toBeTruthy();
    expect(screen.getByText("FEFO Stock, Expiry, or MRP Guardrail Triggered")).toBeTruthy();
  });
});
