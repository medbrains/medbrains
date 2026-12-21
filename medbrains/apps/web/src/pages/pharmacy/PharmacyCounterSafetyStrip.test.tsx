import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { classifyBasketCompliance, PharmacyCounterSafetyStrip } from "./PharmacyCounterSafetyStrip";

describe("PharmacyCounterSafetyStrip (FEFO & Schedule X/H1/NDPS guard)", () => {
  afterEach(() => cleanup());

  it("classifies Schedule X/NDPS, H1, H, FEFO shortages, and MRP ceiling violations", () => {
    const res = classifyBasketCompliance([
      { drugName: "Morphine 10mg", quantity: 2, unitPrice: 120, schedule: "X", isControlled: true },
      { drugName: "Cefixime 200", quantity: 10, unitPrice: 15, schedule: "H1", stock: 5, mrp: 12 },
      { drugName: "Amoxicillin", quantity: 1, unitPrice: 10, schedule: "H", stock: 20, mrp: 10 },
      { drugName: "Paracetamol", quantity: 2, unitPrice: 5, stock: 50, mrp: 5 },
    ]);
    expect(res.controlledDrugs).toEqual(["Morphine 10mg"]);
    expect(res.h1RegisterDrugs).toEqual(["Cefixime 200"]);
    expect(res.scheduleHDrugs).toEqual(["Amoxicillin"]);
    expect(res.shortageDrugs).toEqual(["Cefixime 200 (10 req / 5 avail)"]);
    expect(res.mrpViolations).toEqual(["Cefixime 200 (> MRP 12.00)"]);
  });

  it("renders null for empty basket and displays hard lock + FEFO/MRP alerts when triggered", () => {
    const { container, rerender } = render(
      <MantineProvider>
        <PharmacyCounterSafetyStrip lines={[]} />
      </MantineProvider>,
    );
    expect(container.querySelector("p")).toBeNull();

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
            { drugName: "Meropenem 1g", quantity: 1, unitPrice: 800, schedule: "H1", stock: 5 },
            { drugName: "Azithromycin", quantity: 1, unitPrice: 90, schedule: "H", stock: 10 },
          ]}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("FEFO Auto-Batch")).toBeTruthy();
    expect(screen.getByText("Schedule H1 Register (1)")).toBeTruthy();
    expect(screen.getByText("Schedule H Rx (1)")).toBeTruthy();
    expect(screen.getByText("Controlled Substance Hard Lock (Schedule X / NDPS)")).toBeTruthy();
    expect(screen.getByText("FEFO Stock or MRP Guardrail Triggered")).toBeTruthy();
  });
});
