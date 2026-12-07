import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PatientSearchSelect } from "./PatientSearchSelect";

const getPatientMock = vi.fn();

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
    findPatients: vi.fn().mockResolvedValue([]),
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
});
