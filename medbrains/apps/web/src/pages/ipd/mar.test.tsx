import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  confirmDeleteDiagnosis,
  confirmDischargePatient,
} from "@/components/Clinical/confirm-clinical";
import { MarTab } from "./mar";

const listMarMock = vi.fn();
const confirmDestructiveMock = vi.fn();

vi.mock("@medbrains/stores", () => ({
  useHasPermission: () => true,
}));

vi.mock("@/services/ipd.service", () => ({
  ipdService: {
    listMar: (...args: unknown[]) => listMarMock(...args),
  },
}));

vi.mock("@/components/Signatures/SignRecordButton", () => ({
  SignRecordButton: () => <button type="button">Sign</button>,
}));

vi.mock("@/lib/confirm-destructive", () => ({
  confirmDestructive: (...args: unknown[]) => confirmDestructiveMock(...args),
}));

function renderMar(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <MantineProvider>
        <MarTab admissionId="adm-1" />
      </MantineProvider>
    </QueryClientProvider>,
  );
}

describe("MarTab clinical error handling", () => {
  beforeEach(() => {
    listMarMock.mockReset();
    confirmDestructiveMock.mockReset();
  });

  it("shows full QueryError when initial load fails instead of empty state", async () => {
    listMarMock.mockRejectedValueOnce(new Error("MAR offline"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderMar(client);

    await waitFor(() => {
      expect(screen.getByText("Could not load medication administration record")).toBeTruthy();
    });
    expect(screen.queryByText("No medication records yet.")).toBeNull();
  });

  it("keeps cached MAR rows visible beneath an error banner when refresh fails", async () => {
    const base = {
      dose: "6 U",
      route: "SC",
      scheduled_at: "2026-12-07T08:00:00Z",
      is_high_alert: true,
      administered_by: "u-1",
    };
    const rows = [
      {
        ...base,
        id: "mar-1",
        drug_name: "Insulin Regular",
        status: "given",
        is_cytotoxic: true,
        patients_own: true,
        double_checked_by: null,
      },
      {
        ...base,
        id: "mar-2",
        drug_name: "Heparin",
        status: "scheduled",
        is_cytotoxic: false,
        patients_own: false,
        double_checked_by: "nurse-2",
      },
    ];
    listMarMock.mockRejectedValueOnce(new Error("Refresh timed out"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["ipd-mar", "adm-1"], rows);
    renderMar(client);

    await waitFor(() => {
      expect(screen.getByText("Could not refresh medication administration record")).toBeTruthy();
      expect(screen.getByText("Insulin Regular")).toBeTruthy();
      expect(screen.getAllByText("HIGH ALERT")).toHaveLength(2);
      expect(screen.getByText("Chemotherapy")).toBeTruthy();
      expect(screen.getByText("Needs witness")).toBeTruthy();
      expect(screen.getByText("Verified")).toBeTruthy();
    });
  });

  it("shows loading skeleton, empty copy, and destructive confirmation helpers", async () => {
    listMarMock.mockResolvedValueOnce([]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderMar(client);
    expect(screen.getByLabelText("Loading medication administration record")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("No medication records yet.")).toBeTruthy());

    const onConfirm = vi.fn();
    confirmDeleteDiagnosis("Essential hypertension", onConfirm);
    confirmDischargePatient(onConfirm);
    expect(confirmDestructiveMock).toHaveBeenCalledTimes(2);
  });
});
