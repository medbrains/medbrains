import { MantineProvider } from "@mantine/core";
import type { BedDashboardRow, BedDashboardSummary } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BedCensusCard } from "./BedCensusCard";
import { BedDashboardTab } from "./bed-dashboard";

const mockNavigate = vi.fn();
const mockSummary = vi.fn<() => Promise<BedDashboardSummary[]>>();
const mockBeds = vi.fn<() => Promise<BedDashboardRow[]>>();

vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useNavigate: () => mockNavigate,
}));
vi.mock("@medbrains/stores", async (orig) => ({
  ...(await orig<typeof import("@medbrains/stores")>()),
  useHasPermission: () => true,
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("@/services/ipd.service", () => ({
  ipdService: {
    bedDashboardSummary: () => mockSummary(),
    bedDashboardBeds: () => mockBeds(),
    listBedReservations: vi.fn().mockResolvedValue([]),
    updateBedStatus: vi.fn(),
    createBedReservation: vi.fn(),
    updateBedReservationStatus: vi.fn(),
  },
}));

const BEDS = [
  {
    bed_state_id: "bs-1",
    bed_location_id: "loc-1",
    bed_name: "CCU-01",
    ward_id: "w-1",
    ward_name: "Cardiac ICU",
    bed_type_name: "ICU",
    bed_status: "occupied",
    admission_id: "adm-42",
    patient_id: "pat-1",
    patient_name: "Ramesh Kumar",
    patient_uhid: "MB-00412",
  },
  {
    bed_state_id: "bs-2",
    bed_location_id: "loc-2",
    bed_name: "GEN-101",
    ward_id: "w-2",
    ward_name: "General Ward",
    bed_type_name: "General",
    bed_status: "vacant_clean",
  },
] as BedDashboardRow[];

/** Wraps ward board components with Mantine, QueryClient, and MemoryRouter. */
function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe("Ward Board & BedCensusCard", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("navigates straight to inpatient chart when clicking an occupied patient name", () => {
    wrap(
      <BedCensusCard
        bed={BEDS[0]}
        patientName="Ramesh Kumar"
        patientUhid="MB-00412"
        canViewAdmissions
        canAdmit
        canManageBeds
        canReserveBeds
        releasePending={false}
        onTransfer={vi.fn()}
        onOpenHold={vi.fn()}
        onReleaseHold={vi.fn()}
        onStatusChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("Ramesh Kumar"));
    expect(mockNavigate).toHaveBeenCalledWith("/ipd/admissions/adm-42");
  });

  it("filters ward beds live by search text and quick status chips", async () => {
    mockSummary.mockResolvedValue([
      {
        ward_id: "w-1",
        ward_name: "Cardiac ICU",
        total: 10,
        vacant_clean: 2,
        vacant_dirty: 0,
        occupied: 8,
        reserved: 0,
        maintenance: 0,
        blocked: 0,
      },
    ]);
    mockBeds.mockResolvedValue(BEDS);
    wrap(<BedDashboardTab />);
    expect(await screen.findByText("CCU-01")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search ward beds"), { target: { value: "MB-00412" } });
    expect(screen.queryByText("GEN-101")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Occupied" }));
    fireEvent.change(screen.getByLabelText("Search ward beds"), { target: { value: "zzz-none" } });
    expect(await screen.findByText("No beds match your search.")).toBeTruthy();
  });
});
