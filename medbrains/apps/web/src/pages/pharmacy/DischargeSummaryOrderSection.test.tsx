import { MantineProvider } from "@mantine/core";
import type { PatientDischargeSummaryOption } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { pharmacyService } from "@/services/pharmacy.service";
import {
  buildItemsFromDischargeSummary,
  DischargeSummaryOrderSection,
} from "./DischargeSummaryOrderSection";
import { PharmacyOrderForm, useCreatePharmacyOrder } from "./order-form";

vi.mock("@/services/pharmacy.service", () => ({
  pharmacyService: {
    listDischargeSummaries: vi.fn(),
    createDischargeMeds: vi.fn(),
    createPharmacyOrder: vi.fn(),
  },
}));

const sampleSummary: PatientDischargeSummaryOption = {
  id: "ds-1",
  admission_id: "adm-1",
  status: "finalized",
  created_at: "2026-12-30T10:00:00Z",
  medications_on_discharge: [
    { catalog_item_id: "cat-1", drug_name: "Paracetamol 500mg", quantity: 10, unit_price: 2.5 },
    { catalog_item_id: "cat-2", drug_name: "Vitamin D3", quantity: 4, buy_outside: true },
    { drug_name: "   ", quantity: 2 },
  ],
};

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => (
    <MantineProvider>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MantineProvider>
  );
}

function renderWithProviders(ui: React.ReactNode) {
  return render(ui, { wrapper: makeWrapper() });
}

describe("buildItemsFromDischargeSummary", () => {
  it("filters out buy_outside and unnamed medicine lines with counts", () => {
    const r = buildItemsFromDischargeSummary(sampleSummary);
    expect([r.items.length, r.items[0]?.drug_name, r.buyOutsideCount, r.unnamedCount]).toEqual([
      1,
      "Paracetamol 500mg",
      1,
      1,
    ]);
  });
});

describe("DischargeSummaryOrderSection", () => {
  const noop = vi.fn();
  const mount = (pid: string, sid: string | null = null, onApply = noop) =>
    renderWithProviders(
      <DischargeSummaryOrderSection
        patientId={pid}
        selectedSummaryId={sid}
        onSelectSummary={noop}
        onApplyItems={onApply}
      />,
    );

  const mockList = vi.mocked(pharmacyService.listDischargeSummaries);

  it("loads take-home medicines and warns on unnamed lines when a summary is selected", async () => {
    mockList.mockResolvedValue([sampleSummary]);
    const onApplyItems = vi.fn();
    mount("pat-1", "ds-1", onApplyItems);

    fireEvent.click(await screen.findByText(/Load 1 take-home meds/i));
    expect(
      screen.getByText(/1 medicine line\(s\) on the discharge summary have no drug name/i),
    ).toBeInTheDocument();
    expect(onApplyItems).toHaveBeenCalledWith(buildItemsFromDischargeSummary(sampleSummary).items);
  });

  it("handles loading, error, empty, and existing-order states", async () => {
    expect(mount("").container.querySelector("input")).toBeNull();

    mockList.mockReturnValue(new Promise(() => {}));
    mount("pat-1");
    expect(screen.getByText(/Checking patient discharge summaries/i)).toBeInTheDocument();

    mockList.mockRejectedValueOnce(new Error("boom"));
    mount("pat-2");
    expect(await screen.findByText(/Could not load discharge summaries/i)).toBeInTheDocument();

    mockList.mockResolvedValueOnce([{ ...sampleSummary, id: "ds-2", existing_order_id: "ord-99" }]);
    mount("pat-3", "ds-2");
    expect(
      await screen.findByText(/already has a linked pharmacy order \(ord-99\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/marked buy-outside are excluded/i)).toBeInTheDocument();

    mockList.mockResolvedValueOnce([]);
    const empty = mount("pat-empty");
    await waitFor(() => expect(mockList).toHaveBeenCalledWith("pat-empty"));
    expect(empty.container.querySelector("input")).toBeNull();
  });

  it("submits discharge meds via useCreatePharmacyOrder when a summary is selected", async () => {
    const onSuccess = vi.fn();
    const detail = {
      order: { id: "o-1", patient_id: "p-1", dispensing_type: "discharge" },
      items: [],
    };
    vi.mocked(pharmacyService.createDischargeMeds).mockResolvedValueOnce(detail as never);
    const { result } = renderHook(
      () =>
        useCreatePharmacyOrder({
          selectedSummary: sampleSummary,
          reset: noop,
          clearSummary: noop,
          onSuccess,
        }),
      { wrapper: makeWrapper() },
    );
    await act(() => result.current.mutateAsync({ patient_id: "p-1", items: [] }));
    expect(onSuccess).toHaveBeenCalledWith(detail);
    vi.mocked(pharmacyService.createPharmacyOrder).mockRejectedValueOnce(new Error("blocked"));
    const reg = renderHook(
      () =>
        useCreatePharmacyOrder({
          selectedSummary: null,
          reset: noop,
          clearSummary: noop,
          onSuccess,
        }),
      { wrapper: makeWrapper() },
    );
    await expect(
      act(() => reg.result.current.mutateAsync({ patient_id: "p-1", items: [] })),
    ).rejects.toThrow("blocked");
    renderWithProviders(
      <PharmacyOrderForm
        initialPatientId="pat-1"
        canViewPatientRecord={false}
        onCancel={noop}
        onSuccess={noop}
      />,
    );
    expect(screen.getByText(/Medicine order/i)).toBeInTheDocument();
  });
});
