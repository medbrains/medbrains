import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCohortExportDraft,
  DeIdCohortExplorerPanel,
  formatSuppressedCount,
} from "./DeIdCohortExplorerPanel";

describe("DeIdCohortExplorerPanel (Cross-Linked De-Identified Cohort Builder)", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("enforces k>=5 small-cell suppression and selects OMOP when 2+ clinical domains cross-link", () => {
    expect(formatSuppressedCount(-2)).toBe("0");
    expect(formatSuppressedCount(0)).toBe("0");
    expect(formatSuppressedCount(4)).toBe("<5 (suppressed)");
    expect(formatSuppressedCount(5)).toBe("5");
    expect(formatSuppressedCount(42)).toBe("42");

    const multi = buildCohortExportDraft({
      diagnosis: "E11 Type 2 Diabetes Mellitus",
      biomarker: "HbA1c >= 8.0%",
      therapy: "SGLT2 Inhibitor / GLP-1 RA",
      outcome: "30-day readmission & length of stay",
    });
    expect(multi.dataset).toBe("omop");
    expect(multi.linkedDomains).toBe(3);
    expect(multi.purpose).toContain("k>=5 cell suppression");

    const singleLab = buildCohortExportDraft({
      diagnosis: "",
      biomarker: "eGFR < 60 mL/min",
      therapy: "",
      outcome: "90-day biomarker delta",
    });
    expect(singleLab.dataset).toBe("labs");
    expect(singleLab.linkedDomains).toBe(1);

    const singleMed = buildCohortExportDraft({
      diagnosis: "",
      biomarker: "",
      therapy: "Basal-Bolus Insulin",
      outcome: "30-day readmission & length of stay",
    });
    expect(singleMed.dataset).toBe("medicines");
  });

  it("hands the composed OMOP cohort draft directly into the IEC export modal callback", () => {
    const onRequestExport = vi.fn();
    render(
      <MantineProvider>
        <DeIdCohortExplorerPanel onRequestExport={onRequestExport} />
      </MantineProvider>,
    );

    expect(screen.getByText("Zero PHI · k≥5 Suppressed")).toBeTruthy();
    expect(screen.getByText("OMOP Cross-Link (3 domains)")).toBeTruthy();

    fireEvent.click(screen.getByRole("combobox", { name: "Diagnosis (ICD-10)" }));
    fireEvent.click(screen.getByText("Any diagnosis"));
    fireEvent.click(screen.getByRole("combobox", { name: "Biochemistry / Lab" }));
    fireEvent.click(screen.getByText("Any biochemistry / lab"));
    fireEvent.click(screen.getByRole("combobox", { name: "Therapy / Drug Class" }));
    fireEvent.click(screen.getByText("Basal-Bolus Insulin"));
    fireEvent.click(screen.getByRole("combobox", { name: "Clinical Outcome" }));
    fireEvent.click(screen.getByText("90-day biomarker delta"));
    expect(screen.getByText("Dataset: medicines")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Request IEC Export for Cohort/i }));
    expect(onRequestExport).toHaveBeenCalledWith(
      expect.objectContaining({
        dataset: "medicines",
        purpose: expect.stringContaining("Basal-Bolus Insulin"),
      }),
    );
  });
});
