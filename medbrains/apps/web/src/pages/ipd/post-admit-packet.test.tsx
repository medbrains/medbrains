import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IpdNewAdmissionPage } from "../ipd";

vi.mock("@medbrains/stores", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medbrains/stores")>();
  return { ...actual, useHasPermission: () => true };
});

vi.mock("@/hooks/useRequirePermission", () => ({
  useRequirePermission: () => undefined,
}));

vi.mock("./admission-form", () => ({
  AdmissionForm: ({
    onCreated,
  }: {
    onCreated?: (res: {
      admission: { id: string; admission_number: string; patient_id: string };
    }) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onCreated?.({
          admission: {
            id: "adm-new-9",
            admission_number: "IP-2026-00999",
            patient_id: "pat-9",
          },
        })
      }
    >
      Trigger Admit Success
    </button>
  ),
}));

vi.mock("@/components/Ipd/WristbandPrintModal", () => ({
  WristbandPrintModal: () => null,
}));
vi.mock("@/components/Print/PrintDocumentButton", () => ({
  PrintDocumentButton: ({ documentKey }: { documentKey: string }) => <span>{documentKey}</span>,
}));
vi.mock("./print-admission-button", () => ({
  PrintAdmissionButton: () => null,
}));

describe("IpdNewAdmissionPage post-admit packet handoff", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("opens AdmissionPacketModal right after admission succeeds and navigates to chart on close", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/ipd/new"]}>
            <Routes>
              <Route path="/ipd/new" element={<IpdNewAdmissionPage />} />
              <Route
                path="/ipd/admissions/:admissionId"
                element={<div data-testid="chart-landed">Chart Landed</div>}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger Admit Success" }));
    expect(await screen.findByText("Admission Packet · IP-2026-00999")).toBeTruthy();
    expect(screen.getByText("consent.general")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(await screen.findByTestId("chart-landed")).toBeTruthy();
  });
});
