import { MantineProvider } from "@mantine/core";
import { P } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PatientSearchSelect } from "./PatientSearchSelect";

const getPatientMock = vi.fn();
const findPatientsMock = vi.fn();
let grantedPermissions = new Set<string>([P.PATIENTS.VIEW, P.PATIENTS.FIND, P.PATIENTS.LIST]);

vi.mock("@medbrains/stores", () => ({
  useHasPermission: (code: string) => grantedPermissions.has(code),
}));

vi.mock("./PermissionedFieldValue", () => ({
  useProtectedFieldAccess: () => "edit",
}));

vi.mock("./Patient/PatientSearchBox", () => ({
  patientSearchMinChars: () => 2,
  usePatientSearchBy: () => ({
    by: "all",
    setBy: vi.fn(),
    opdOn: false,
    settingsFailed: false,
  }),
}));

vi.mock("@/services/lookups.service", () => ({
  lookupsService: {
    findPatients: (...args: unknown[]) => findPatientsMock(...args),
    listPatients: vi.fn().mockResolvedValue({ patients: [] }),
    getPatient: (...args: unknown[]) => getPatientMock(...args),
  },
}));

/** Mount a component inside fresh QueryClient and Mantine providers. */
function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MantineProvider>{ui}</MantineProvider>
    </QueryClientProvider>,
  );
}

describe("PatientSearchSelect pre-filled and locked context", () => {
  beforeEach(() => {
    getPatientMock.mockReset();
    findPatientsMock.mockReset();
    findPatientsMock.mockResolvedValue([]);
    grantedPermissions = new Set<string>([P.PATIENTS.VIEW, P.PATIENTS.FIND, P.PATIENTS.LIST]);
  });

  it("auto-resolves patient display name when value is pre-filled without selectedDisplay", async () => {
    getPatientMock.mockResolvedValueOnce({
      id: "pat-1",
      first_name: "Ananya",
      last_name: "Sharma",
      uhid: "UHID-2026-0042",
    });

    wrap(<PatientSearchSelect value="pat-1" onChange={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("Ananya Sharma (UHID-2026-0042)")).toBeTruthy();
    });
    expect(getPatientMock).toHaveBeenCalledWith("pat-1");
  });

  it("falls back to Selected patient instead of hanging when patients.view is absent or fetch fails", async () => {
    grantedPermissions = new Set<string>([P.PATIENTS.FIND, P.PATIENTS.LIST]);
    wrap(<PatientSearchSelect value="pat-2" onChange={vi.fn()} withSearchBy locked />);

    const withoutView = screen.getByDisplayValue("Selected patient") as HTMLInputElement;
    expect(withoutView.readOnly).toBe(true);
    expect(getPatientMock).not.toHaveBeenCalled();

    grantedPermissions = new Set<string>([P.PATIENTS.VIEW]);
    getPatientMock.mockRejectedValueOnce(new Error("forbidden"));
    wrap(<PatientSearchSelect value="pat-err" onChange={vi.fn()} locked />);

    await waitFor(() => {
      expect(screen.getAllByDisplayValue("Selected patient").length).toBeGreaterThanOrEqual(2);
    });
  });

  it("renders matching patient identity rows during search and respects explicit selectedDisplay", async () => {
    findPatientsMock.mockResolvedValueOnce([
      {
        id: "pat-3",
        uhid: "UHID-2026-0105",
        first_name: "Meera",
        last_name: "Nair",
        date_of_birth: "1990-04-12",
        phone: "9876543210",
        gender: "female",
      },
    ]);
    wrap(<PatientSearchSelect value="" onChange={vi.fn()} initialSearch="Meera" />);

    fireEvent.focus(screen.getByPlaceholderText("Search by name, phone, UHID or Aadhaar"));

    await waitFor(() => {
      expect(screen.getByText("Meera Nair")).toBeTruthy();
      expect(screen.getByText("UHID-2026-0105")).toBeTruthy();
      expect(screen.getByText("9876543210")).toBeTruthy();
    });

    wrap(
      <PatientSearchSelect
        value="pat-4"
        selectedDisplay="Rohan Verma (UHID-04)"
        onChange={vi.fn()}
        locked
      />,
    );
    expect(screen.getByDisplayValue("Rohan Verma (UHID-04)")).toBeTruthy();
  });
});
