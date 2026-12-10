import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NursingShiftBrainPanel } from "./NursingShiftBrainPanel";

describe("NursingShiftBrainPanel & IvInfusionCalculatorModal (MB-282)", () => {
  it("renders overdue/high-alert badges and opens the High-Alert IV Infusion Calculator modal", async () => {
    render(
      <MantineProvider>
        <NursingShiftBrainPanel
          defaultShift="morning"
          marTasks={[
            {
              id: "mar-1",
              hour: 8,
              kind: "mar",
              label: "Norepinephrine 4mg/250mL",
              detail: "0.1 mcg/kg/min · IV",
              status: "overdue",
              isHighAlert: true,
            },
          ]}
        />
      </MantineProvider>,
    );

    expect(screen.getByText("Nursing Shift Brain")).toBeTruthy();
    expect(screen.getByText("Overdue: 1")).toBeTruthy();
    expect(screen.getByText("High-Alert: 1")).toBeTruthy();
    expect(screen.getByText("Norepinephrine 4mg/250mL")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /IV Infusion Calculator/i }));
    expect(await screen.findByText("High-Alert IV Infusion Calculator")).toBeTruthy();
    expect(await screen.findByText(/ISMP High-Alert/i)).toBeTruthy();
    expect(await screen.findByText(/Pump: 26.25 mL\/hr/i)).toBeTruthy();
  });
});
