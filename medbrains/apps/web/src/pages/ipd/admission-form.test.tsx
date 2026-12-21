import { MantineProvider } from "@mantine/core";
import type { BedDashboardRow, WardListRow } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IpdNewAdmissionPage } from "../ipd";
import { AdmissionForm } from "./admission-form";
import { VacantBedFooter } from "./BedCardFooters";
import { WardsTab } from "./wards";

const mockCreateAdmission = vi.fn();
const mockUpdateWard = vi.fn();
const mockListWards = vi.fn<() => Promise<WardListRow[]>>();

vi.mock("@/services/ipd.service", () => ({
  ipdService: {
    createAdmission: (...args: unknown[]) => mockCreateAdmission(...args),
    updateWard: (...args: unknown[]) => mockUpdateWard(...args),
    listWards: (...args: []) => mockListWards(...args),
    listIpTypes: vi.fn().mockResolvedValue([]),
    checkRoomEligibility: vi.fn().mockResolvedValue({ status: "unpriced" }),
  },
}));

vi.mock("@/services/lookups.service", () => ({
  lookupsService: {
    listWards: (...args: []) => mockListWards(...args),
    listDepartments: vi.fn().mockResolvedValue([
      { id: "d-obg", code: "OBG", name: "OBG", department_type: "clinical", is_active: true },
      { id: "d-med", code: "MED", name: "Medicine", department_type: "clinical", is_active: true },
    ]),
    listDoctors: vi.fn().mockResolvedValue([
      {
        id: "doc-1",
        full_name: "Rao",
        role: "doctor",
        is_active: true,
        department_ids: ["d-obg"],
      },
    ]),
    listAvailableBeds: vi.fn().mockResolvedValue([
      {
        bed_id: "b-1",
        bed_number: "OBG-1",
        ward_id: "w-obg",
        ward_name: "Maternity",
        room_number: "1",
        bed_type: "Gen",
        is_isolation: false,
      },
    ]),
  },
}));

vi.mock("@medbrains/stores", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medbrains/stores")>();
  return { ...actual, useHasPermission: () => true };
});

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

vi.mock("@/hooks/useRequirePermission", () => ({ useRequirePermission: () => {} }));

vi.mock("@/components", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components")>();
  return { ...actual, useClinicalEmit: () => vi.fn() };
});

const WARDS: WardListRow[] = [
  {
    id: "w-obg",
    code: "OBG",
    name: "Maternity",
    department_id: "d-obg",
    department_name: "OBG",
    ward_type: "general",
    total_beds: 10,
    vacant_beds: 4,
    gender_restriction: "female",
    is_active: true,
  },
];

/** Wraps IPD components in Mantine, QueryClient, and MemoryRouter for unit tests. */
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

describe("IPD interconnected admission links", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("VacantBedFooter pre-fills ward_id and bed_id when assigning a patient", () => {
    const onNavigate = vi.fn();
    const bed = {
      bed_state_id: "bs-1",
      bed_location_id: "b-1",
      ward_id: "w-obg",
      bed_name: "OBG-1",
      bed_status: "vacant_clean",
    } as BedDashboardRow;

    wrap(
      <VacantBedFooter
        bed={bed}
        canAdmit
        canManageBeds={false}
        canReserveBeds={false}
        releasePending={false}
        onNavigate={onNavigate}
        onOpenHold={vi.fn()}
        onReleaseHold={vi.fn()}
        onStatusChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("Assign Patient"));
    expect(onNavigate).toHaveBeenCalledWith("/ipd/new?ward_id=w-obg&bed_id=b-1");
  });

  it("AdmissionForm renders pre-filled ward/bed, clears stale selections on change, and shows referral fields", async () => {
    mockListWards.mockResolvedValue(WARDS);
    wrap(
      <AdmissionForm
        initialPatientId="p-1"
        initialDepartmentId="d-obg"
        initialWardId="w-obg"
        initialBedId="b-1"
        onCancel={vi.fn()}
      />,
    );

    expect(await screen.findByDisplayValue("Maternity (general) · 4/10 free")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /Maternity.*4\/10/i }));
    fireEvent.click(await screen.findByRole("button", { name: /OBG-1/i }));
    expect(screen.getByLabelText("Weight (kg)")).toBeTruthy();
    expect(screen.getByLabelText("Height (cm)")).toBeTruthy();

    fireEvent.click(screen.getByRole("combobox", { name: "Admission Source" }));
    fireEvent.click(await screen.findByText("Referral"));
    fireEvent.change(await screen.findByLabelText("Referral From"), {
      target: { value: "City Clinic" },
    });
    fireEvent.change(screen.getByLabelText("Referral Doctor"), { target: { value: "Dr. Sen" } });
    fireEvent.change(screen.getByLabelText("Referral Notes"), { target: { value: "Stable" } });
    fireEvent.change(screen.getByLabelText("Weight (kg)"), { target: { value: "68" } });
    fireEvent.change(screen.getByLabelText("Height (cm)"), { target: { value: "172" } });

    const deptInput = screen.getByPlaceholderText("Select department...");
    fireEvent.click(deptInput);
    fireEvent.click(await screen.findByText("Medicine"));
    await waitFor(() =>
      expect((screen.getByPlaceholderText("Select ward...") as HTMLInputElement).value).toBe(""),
    );
  });

  it("IpdNewAdmissionPage reads ward_id and bed_id query params into the admission form", async () => {
    mockListWards.mockResolvedValue(WARDS);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/ipd/new?ward_id=w-obg&bed_id=b-1"]}>
            <IpdNewAdmissionPage />
          </MemoryRouter>
        </QueryClientProvider>
      </MantineProvider>,
    );
    expect(await screen.findByDisplayValue("Maternity (general) · 4/10 free")).toBeTruthy();
  });

  it("WardsTab edit modal exposes linked department and saves department_id", async () => {
    mockListWards.mockResolvedValue(WARDS);
    mockUpdateWard.mockResolvedValue({ ok: true });
    wrap(<WardsTab />);

    const editBtn = await screen.findByLabelText("Edit");
    fireEvent.click(editBtn);

    expect(await screen.findByText("Edit Ward: OBG")).toBeTruthy();
    expect(screen.getByLabelText("Linked department")).toBeTruthy();
    fireEvent.click(screen.getByText("Save Changes"));
    await waitFor(() =>
      expect(mockUpdateWard).toHaveBeenCalledWith(
        "w-obg",
        expect.objectContaining({ department_id: "d-obg" }),
      ),
    );
  });
});
