import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  confirmDeleteDiagnosis,
  confirmDischargePatient,
} from "@/components/Clinical/confirm-clinical";
import { MarTab } from "./mar";

const listMarMock = vi.fn();
const confirmDestructiveMock = vi.fn();

vi.mock("@medbrains/stores", () => ({ useHasPermission: () => true }));
vi.mock("@/services/ipd.service", () => ({
  ipdService: { listMar: (...args: unknown[]) => listMarMock(...args) },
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

/** Compact MAR fixture row builder. */
function row(id: string, drug_name: string, status: string, extra = {}) {
  const defaults = { dose: "6 U", route: "SC", scheduled_at: "2026-12-07T08:00:00Z" };
  const flags = { is_high_alert: true, is_cytotoxic: false, patients_own: false };
  return {
    id,
    drug_name,
    status,
    administered_by: "u-1",
    double_checked_by: null,
    ...defaults,
    ...flags,
    ...extra,
  };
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
    listMarMock.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(listMarMock).toHaveBeenCalledTimes(2));
  });

  it("keeps cached MAR rows visible beneath an error banner when refresh fails", async () => {
    const rows = [
      row("mar-1", "Insulin Regular", "given", { is_cytotoxic: true, patients_own: true }),
      row("mar-2", "Heparin", "scheduled", { double_checked_by: "nurse-2" }),
      row("mar-3", "Paracetamol", "other", { is_high_alert: false }),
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
      expect(screen.getByText("Paracetamol")).toBeTruthy();
    });
    listMarMock.mockResolvedValueOnce(rows);
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(listMarMock).toHaveBeenCalledTimes(2));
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

  it("treats witnessed_by as verified for high-alert given doses", async () => {
    const rows = [
      row("mar-w", "Potassium Chloride", "given", {
        witnessed_by: "nurse-2",
        double_checked_by: null,
      }),
      row("mar-u", "Heparin", "given", {
        witnessed_by: null,
        double_checked_by: null,
      }),
    ];
    listMarMock.mockResolvedValueOnce(rows);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderMar(client);

    await waitFor(() => expect(screen.getByText("Potassium Chloride")).toBeTruthy());
    expect(screen.getAllByText("Verified")).toHaveLength(1);
    expect(screen.getAllByText("Needs witness")).toHaveLength(1);
    expect(screen.getAllByText("Pending")).toHaveLength(1);
  });
});
