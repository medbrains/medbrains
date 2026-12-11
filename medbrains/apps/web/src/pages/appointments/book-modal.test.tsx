import { useModuleStore, usePermissionStore } from "@medbrains/stores";
import type { NhcxEligibilityCheck } from "@medbrains/types";
import { P } from "@medbrains/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";

const mocks = vi.hoisted(() => ({
  listNhcxEligibility: vi.fn<(patientId: string) => Promise<NhcxEligibilityCheck[]>>(),
}));

vi.mock("@medbrains/api/modules/insurance", () => ({
  insuranceApi: {
    listNhcxEligibility: mocks.listNhcxEligibility,
    checkNhcxEligibility: vi.fn(),
  },
}));

vi.mock("@/services/appointments.service", () => ({
  appointmentsService: {
    listDepartments: vi.fn(async () => [{ id: "dept-1", name: "General Medicine" }]),
    listSetupUsers: vi.fn(async () => [{ id: "doc-1", full_name: "Dr Meera", role: "doctor" }]),
    listPatients: vi.fn(async () => ({
      patients: [{ id: "pat-1", first_name: "Asha", last_name: "Rao", uhid: "UHID-101" }],
    })),
    getAvailableSlots: vi.fn(async () => []),
    bookAppointment: vi.fn(),
  },
}));

vi.mock("@/services/nhcxSettings.service", () => ({
  nhcxSettingsService: {
    status: vi.fn(async () => ({ ready: true })),
    listParticipants: vi.fn(async () => []),
  },
}));

Element.prototype.scrollIntoView = vi.fn();

const { BookAppointmentModal } = await import("./book-modal");

/** Builds a minimal NHCX eligibility record for booking modal tests. */
function makeCheck(overrides: Partial<NhcxEligibilityCheck> = {}): NhcxEligibilityCheck {
  return {
    id: "elig-1",
    patient_id: "pat-1",
    trigger_point: "scheduling",
    status: "active",
    payer_name: "Star Health",
    coverage_start: "2026-01-01",
    coverage_end: "2026-12-31",
    nhcx_status: "completed",
    nhcx_recipient_code: "star@nhcx",
    nhcx_correlation_id: null,
    nhcx_disposition: null,
    nhcx_response_at: "2026-12-01T10:00:00Z",
    nhcx_result: null,
    created_at: "2026-12-01T09:59:00Z",
    ...overrides,
  };
}

/** Selects the mocked patient inside the open booking modal. */
async function selectPatient() {
  const input = await screen.findByPlaceholderText("Select patient");
  await userEvent.click(input);
  await userEvent.click(await screen.findByText("Asha Rao (UHID-101)"));
}

describe("BookAppointmentModal NHCX eligibility (MB-26)", () => {
  beforeEach(() => {
    useModuleStore.getState().clearModules();
    usePermissionStore.getState().clearPermissions();
    mocks.listNhcxEligibility.mockReset();
  });

  afterEach(() => {
    useModuleStore.getState().clearModules();
    usePermissionStore.getState().clearPermissions();
  });

  it("shows compact coverage badge and check trigger once a patient is selected", async () => {
    usePermissionStore
      .getState()
      .setPermissions("front_office", [P.INSURANCE.NHCX.VIEW, P.INSURANCE.NHCX.SUBMIT]);
    mocks.listNhcxEligibility.mockResolvedValue([makeCheck()]);

    render(<BookAppointmentModal opened onClose={vi.fn()} />);
    expect(screen.queryByText("Coverage (NHCX)")).not.toBeInTheDocument();
    expect(mocks.listNhcxEligibility).not.toHaveBeenCalled();

    await selectPatient();

    await waitFor(() => expect(mocks.listNhcxEligibility).toHaveBeenCalledWith("pat-1"));
    expect(await screen.findByText("Policy in force")).toBeInTheDocument();
    expect(screen.getByText("Star Health")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check eligibility" })).toBeInTheDocument();
  });

  it("surfaces NHCX outage as unavailable without blocking walk-in booking flow", async () => {
    usePermissionStore.getState().setPermissions("front_office", [P.INSURANCE.NHCX.VIEW]);
    mocks.listNhcxEligibility.mockRejectedValue(new Error("gateway down"));

    render(<BookAppointmentModal opened onClose={vi.fn()} />);
    await selectPatient();

    expect(await screen.findByText("Eligibility unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check eligibility" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select Time Slot" })).toBeInTheDocument();
  });

  it("hides eligibility strip and skips query when staff lack NHCX permissions", async () => {
    render(<BookAppointmentModal opened onClose={vi.fn()} />);
    await selectPatient();

    expect(screen.queryByText("Coverage (NHCX)")).not.toBeInTheDocument();
    expect(mocks.listNhcxEligibility).not.toHaveBeenCalled();
  });

  it("hides eligibility strip for SUBMIT-only staff without VIEW permission", async () => {
    usePermissionStore.getState().setPermissions("front_office", [P.INSURANCE.NHCX.SUBMIT]);

    render(<BookAppointmentModal opened onClose={vi.fn()} />);
    await selectPatient();

    expect(screen.queryByText("Coverage (NHCX)")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check eligibility" })).not.toBeInTheDocument();
    expect(mocks.listNhcxEligibility).not.toHaveBeenCalled();
  });

  it("hides eligibility strip when the billing brick is disabled", async () => {
    usePermissionStore
      .getState()
      .setPermissions("front_office", [P.INSURANCE.NHCX.VIEW, P.INSURANCE.NHCX.SUBMIT]);
    useModuleStore.getState().setDisabledModules(["billing"]);

    render(<BookAppointmentModal opened onClose={vi.fn()} />);
    await selectPatient();

    expect(screen.queryByText("Coverage (NHCX)")).not.toBeInTheDocument();
    expect(mocks.listNhcxEligibility).not.toHaveBeenCalled();
  });
});
