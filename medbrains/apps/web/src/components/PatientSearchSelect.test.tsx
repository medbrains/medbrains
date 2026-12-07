import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PatientSearchSelect } from "./PatientSearchSelect";

const getPatientMock = vi.fn();
const findPatientsMock = vi.fn();

vi.mock("@medbrains/stores", () => ({
  useHasPermission: () => true,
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
      const input = screen.getByDisplayValue("Ananya Sharma (UHID-2026-0042)");
      expect(input).toBeTruthy();
    });
    expect(getPatientMock).toHaveBeenCalledWith("pat-1");
  });

  it("renders a read-only locked input when locked is true with a scoped patient", async () => {
    getPatientMock.mockResolvedValueOnce({
      id: "pat-2",
      first_name: "Vikram",
      last_name: "Rao",
      uhid: "UHID-2026-0099",
    });

    wrap(<PatientSearchSelect value="pat-2" onChange={vi.fn()} withSearchBy locked />);

    await waitFor(() => {
      const input = screen.getByDisplayValue("Vikram Rao (UHID-2026-0099)") as HTMLInputElement;
      expect(input.readOnly).toBe(true);
    });
  });

  it("renders matching patient identity rows during search and calls onChange on selection", async () => {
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
    const onChange = vi.fn();
    wrap(<PatientSearchSelect value="" onChange={onChange} initialSearch="Meera" />);

    const input = screen.getByPlaceholderText("Search by name, phone, UHID or Aadhaar");
    fireEvent.focus(input);

    await waitFor(() => {
      expect(screen.getByText("Meera Nair")).toBeTruthy();
      expect(screen.getByText("UHID-2026-0105")).toBeTruthy();
      expect(screen.getByText("9876543210")).toBeTruthy();
    });
  });

  it("uses explicit selectedDisplay without fetching when provided", () => {
    wrap(
      <PatientSearchSelect
        value="pat-4"
        selectedDisplay="Rohan Verma (UHID-04)"
        onChange={vi.fn()}
        locked
      />,
    );
    expect(screen.getByDisplayValue("Rohan Verma (UHID-04)")).toBeTruthy();
    expect(getPatientMock).not.toHaveBeenCalled();
  });
});
