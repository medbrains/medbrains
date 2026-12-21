import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { resolveIso6710Tube, SpecimenTubeBadge } from "./SpecimenTubeBadge";

describe("SpecimenTubeBadge (ISO 6710 vacutainer cap colors)", () => {
  afterEach(() => cleanup());

  it("maps standard blood specimen strings to ISO 6710 tube cap specs and ignores non-blood specimens", () => {
    expect(resolveIso6710Tube("EDTA Whole Blood")?.symbol).toBe("EDTA");
    expect(resolveIso6710Tube("Serum (SST)")?.symbol).toBe("SST");
    expect(resolveIso6710Tube("Sodium Citrate PT/INR")?.symbol).toBe("CIT");
    expect(resolveIso6710Tube("Fluoride Fasting Glucose")?.symbol).toBe("NaF");
    expect(resolveIso6710Tube("Lithium Heparin Plasma")?.symbol).toBe("HEP");
    expect(resolveIso6710Tube("Plain Clot Activator")?.symbol).toBe("PLAIN");
    expect(resolveIso6710Tube("Urine Midstream")).toBeNull();
    expect(resolveIso6710Tube("   ")).toBeNull();
  });

  it("renders ISO tube cap badge for blood tubes, neutral badge for urine, and null when empty", () => {
    const { container, rerender } = render(
      <MantineProvider>
        <SpecimenTubeBadge sampleType={null} />
      </MantineProvider>,
    );
    expect(container.querySelector("span")).toBeNull();

    rerender(
      <MantineProvider>
        <SpecimenTubeBadge sampleType="EDTA Whole Blood" />
      </MantineProvider>,
    );
    expect(screen.getByText("EDTA")).toBeTruthy();
    expect(screen.getByText("Lavender (EDTA)")).toBeTruthy();

    rerender(
      <MantineProvider>
        <SpecimenTubeBadge sampleType="Urine" />
      </MantineProvider>,
    );
    expect(screen.getByText("Urine")).toBeTruthy();
  });
});
