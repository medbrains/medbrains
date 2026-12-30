import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdmissionDetail } from "./admission-detail";

vi.mock("@medbrains/stores", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medbrains/stores")>();
  return { ...actual, useHasPermission: () => true };
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/services/ipd.service", () => ({
  ipdService: {
    getAdmission: vi.fn().mockResolvedValue({
      admission: {
        id: "adm-1",
        admission_number: "IP-2026-00412",
        patient_id: "pat-1",
        encounter_id: "enc-1",
        status: "admitted",
        bed_id: "bed-1",
        admitted_at: "2026-12-20T09:00:00Z",
        provisional_diagnosis: "Pneumonia",
        is_fall_risk: false,
        is_pressure_injury_risk: false,
        is_critical: false,
      },
      encounter: { id: "enc-1" },
      tasks: [],
      attenders: [],
    }),
    listPrescriptions: vi.fn().mockResolvedValue([]),
    getAdmissionInvestigations: vi.fn().mockResolvedValue({ lab_orders: [], radiology_orders: [] }),
    getDischargeSummary: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock("@/services/mrd.service", () => ({
  mrdService: { listMrdCaseSheetPackets: vi.fn().mockResolvedValue([]) },
}));
vi.mock("@/services/billing.service", () => ({
  billingService: { listInvoices: vi.fn().mockResolvedValue({ invoices: [] }) },
}));
vi.mock("@/services/pharmacy.service", () => ({
  pharmacyService: { listPharmacyOrders: vi.fn().mockResolvedValue({ orders: [] }) },
}));
vi.mock("@/components/Patient/PatientContextBanner", () => ({
  PatientContextBanner: () => <div data-testid="patient-banner" />,
}));
vi.mock("@/components/Patient/PatientFlowNavigator", () => ({
  PatientFlowNavigator: () => <div data-testid="flow-nav" />,
}));
vi.mock("@/components/Patient/PatientJourneyActions", () => ({
  PatientJourneyActions: () => <div data-testid="journey-actions" />,
}));
vi.mock("@/components/Print/PrintDocumentButton", () => ({
  PrintDocumentButton: ({ documentKey }: { documentKey: string }) => (
    <button type="button">{documentKey}</button>
  ),
}));
vi.mock("@/components", () => ({
  DocumentActions: () => null,
  OperationalSignal: ({ label }: { label: string }) => <span>{label}</span>,
  useClinicalEmit: () => vi.fn(),
}));
vi.mock("./overview", () => ({
  OverviewTab: () => <div data-testid="ipd-overview-tab">Overview content</div>,
}));
vi.mock("./print-admission-button", () => ({
  PrintAdmissionButton: () => null,
}));
vi.mock("@/components/OrderBasket/OrderBasketWorkspace", () => ({
  OrderBasketWorkspace: () => null,
}));
vi.mock("./generate-discharge-summary-modal", () => ({
  GenerateDischargeSummaryModal: () => null,
}));
vi.mock("./bed-transfer-modal", () => ({ BedTransferModal: () => null }));
vi.mock("@/components/Ipd/DamaModal", () => ({ DamaModal: () => null }));
vi.mock("@/components/Ipd/MarkDeathModal", () => ({ MarkDeathModal: () => null }));
vi.mock("@/components/Ipd/WristbandPrintModal", () => ({ WristbandPrintModal: () => null }));
vi.mock("@/components/Ipd/TransferOutModal", () => ({ TransferOutModal: () => null }));

describe("AdmissionDetail clean full-width workspace", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("hides the redundant section switch and collapses quick actions rail until toggled", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/ipd/admissions/adm-1"]}>
            <AdmissionDetail admissionId="adm-1" canCreate canManageBeds canDischarge />
          </MemoryRouter>
        </QueryClientProvider>
      </MantineProvider>,
    );

    expect(await screen.findByTestId("ipd-overview-tab")).toBeTruthy();
    expect(screen.queryByText("workspace.title")).toBeNull();
    expect(screen.getByTestId("ipd-action-rail-col").style.display).toBe("none");

    const toggleBtn = screen.getByRole("button", { name: "Quick actions" });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggleBtn);

    expect(screen.getByTestId("ipd-action-rail-col").style.display).toBe("");
    expect(screen.getByText("consent.general")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Hide actions" }));
    expect(screen.getByTestId("ipd-action-rail-col").style.display).toBe("none");
  });
});
