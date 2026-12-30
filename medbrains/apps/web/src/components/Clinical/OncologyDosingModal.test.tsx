import { MantineProvider } from "@mantine/core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClinicalSketchModal } from "./ClinicalSketchModal";
import { computeCockcroftGaultCrCl, OncologyDosingModal } from "./OncologyDosingModal";

describe("OncologyDosingModal & ClinicalSketchModal (MB-284)", () => {
  it("computes Cockcroft-Gault CrCl accurately for male and female patients", () => {
    expect(computeCockcroftGaultCrCl(54, 65, 0.9, "female")).toBeCloseTo(73.3, 1);
    expect(computeCockcroftGaultCrCl(54, 65, 0.9, "male")).toBeCloseTo(86.3, 1);
    expect(computeCockcroftGaultCrCl(0, 65, 0.9, "male")).toBeNull();
  });

  it("renders Mosteller BSA, CrCl, and Calvert Carboplatin dose in OncologyDosingModal", () => {
    render(
      <MantineProvider>
        <OncologyDosingModal opened onClose={() => {}} />
      </MantineProvider>,
    );

    expect(screen.getByText("Oncology BSA & Calvert Dosing Calculator")).toBeTruthy();
    expect(screen.getByText(/Mosteller BSA: 1.73 m²/)).toBeTruthy();
    expect(screen.getByText(/CrCl: 73.3 mL\/min/)).toBeTruthy();
    expect(screen.getByText(/Carboplatin: 492 mg/)).toBeTruthy();
  });

  it("renders the 2D stylus ClinicalSketchModal with canvas and PNG export", () => {
    render(
      <MantineProvider>
        <ClinicalSketchModal opened onClose={() => {}} defaultTemplate="eye_fundus" />
      </MantineProvider>,
    );

    expect(screen.getByText("Clinical 2D Stylus Sketch")).toBeTruthy();
    expect(screen.getByLabelText("Clinical stylus sketch canvas")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Export PNG/i })).toBeTruthy();
  });
});
