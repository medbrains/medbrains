import { MantineProvider } from "@mantine/core";
import type { LabOrder } from "@medbrains/types";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CollectSampleModal } from "./CollectSampleModal";
import { resolveIso6710Tube, SpecimenTubeBadge } from "./SpecimenTubeBadge";

vi.mock("@/components/PatientNameCell", () => ({
  PatientNameCell: () => <span>Ramesh Kumar</span>,
}));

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

    rerender(
      <MantineProvider>
        <CollectSampleModal
          opened
          onClose={vi.fn()}
          order={{ id: "ord-12345678", patient_id: "pat-1", priority: "stat" } as LabOrder}
          test={{ name: "CBC", code: "HEM-CBC", sample_type: "EDTA Whole Blood" }}
          scannedId=""
          onScannedIdChange={vi.fn()}
          tubeBarcode=""
          onTubeBarcodeChange={vi.fn()}
          pending={false}
          onConfirm={vi.fn()}
        />
      </MantineProvider>,
    );
    expect(screen.getByText("Lavender (EDTA)")).toBeTruthy();
  });
});
