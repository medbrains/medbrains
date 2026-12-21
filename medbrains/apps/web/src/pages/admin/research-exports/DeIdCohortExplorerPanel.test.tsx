import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResearchExportsPage } from "../research-exports";
import {
  buildCohortExportDraft,
  DeIdCohortExplorerPanel,
  formatSuppressedCount,
} from "./DeIdCohortExplorerPanel";

vi.mock("@/hooks/useRequirePermission", () => ({ useRequirePermission: vi.fn() }));
vi.mock("@medbrains/stores", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medbrains/stores")>();
  return {
    ...actual,
    useAuthStore: (s: (x: { user: { id: string } }) => unknown) => s({ user: { id: "u-1" } }),
  };
});
vi.mock("@/services/researchExports.service", () => ({
  researchExportsService: { list: vi.fn().mockResolvedValue([]) },
}));

describe("DeIdCohortExplorerPanel (Cross-Linked De-Identified Cohort Builder)", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("enforces k>=5 small-cell suppression and selects OMOP when 2+ clinical domains cross-link", () => {
    expect([
      formatSuppressedCount(-2),
      formatSuppressedCount(0),
      formatSuppressedCount(4),
      formatSuppressedCount(5),
      formatSuppressedCount(42),
    ]).toEqual(["0", "0", "<5 (suppressed)", "5", "42"]);
    const multi = buildCohortExportDraft({
      diagnosis: "E11 Type 2 Diabetes Mellitus",
      biomarker: "HbA1c >= 8.0%",
      therapy: "SGLT2 Inhibitor / GLP-1 RA",
      outcome: "30-day readmission & length of stay",
    });
    expect(multi).toMatchObject({ dataset: "omop", linkedDomains: 3 });
    expect(multi.purpose).toContain("k>=5 cell suppression");
    expect(
      buildCohortExportDraft({
        diagnosis: "",
        biomarker: "eGFR < 60 mL/min",
        therapy: "",
        outcome: "90-day biomarker delta",
      }),
    ).toMatchObject({ dataset: "labs", linkedDomains: 1 });
    expect(
      buildCohortExportDraft({
        diagnosis: "",
        biomarker: "",
        therapy: "Basal-Bolus Insulin",
        outcome: "30-day readmission & length of stay",
      }).dataset,
    ).toBe("medicines");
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

  it("opens ResearchExportsPage modal pre-filled from the cohort builder and resets on New request", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={qc}>
          <MantineProvider>
            <ResearchExportsPage />
          </MantineProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Research data exports")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Request IEC Export for Cohort/i }));
    expect(await screen.findByText("Request a research export")).toBeTruthy();
    expect(
      (await screen.findByRole<HTMLTextAreaElement>("textbox", { name: /Purpose of the study/i }))
        .value,
    ).toContain("k>=5 cell suppression");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "New request" }));
    expect(
      (await screen.findByRole<HTMLTextAreaElement>("textbox", { name: /Purpose of the study/i }))
        .value,
    ).toBe("");
  });
});
