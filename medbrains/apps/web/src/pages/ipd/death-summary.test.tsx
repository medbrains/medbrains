import { MantineProvider } from "@mantine/core";
import { P } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeathSummaryTab } from "./death-summary";

const getDeathSummaryMock = vi.fn();
const grantedPerms = new Set<string>();

vi.mock("@medbrains/stores", () => ({
  useHasPermission: (code: string) => grantedPerms.has(code),
}));
vi.mock("@/services/ipd.service", () => ({
  ipdService: {
    getDeathSummary: (...args: unknown[]) => getDeathSummaryMock(...args),
    createDeathSummary: vi.fn(),
  },
}));
vi.mock("@/components/Signatures/SignRecordButton", () => ({
  SignRecordButton: () => <button type="button">Sign</button>,
}));

function renderDeathSummary(dischargeType: "deceased" | "normal" | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MantineProvider>
        <DeathSummaryTab admissionId="adm-1" patientId="pat-1" dischargeType={dischargeType} />
      </MantineProvider>
    </QueryClientProvider>,
  );
}

describe("DeathSummaryTab discharge disposition and permission gates", () => {
  beforeEach(() => {
    getDeathSummaryMock.mockReset();
    getDeathSummaryMock.mockResolvedValue(null);
    grantedPerms.clear();
  });

  it("shows Create Death Summary only for deceased discharge with DEATH_RECORDS_MANAGE", async () => {
    grantedPerms.add(P.IPD.DEATH_RECORDS_MANAGE);
    renderDeathSummary("deceased");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /create death summary/i })).toBeTruthy(),
    );
  });

  it("hides Create Death Summary when caller only has CLINICAL_DOCS_CREATE", async () => {
    grantedPerms.add(P.IPD.CLINICAL_DOCS_CREATE);
    renderDeathSummary("deceased");
    await waitFor(() => expect(screen.getByText("Death Summary")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /create death summary/i })).toBeNull();
  });

  it("blocks creation for non-deceased admissions", async () => {
    grantedPerms.add(P.IPD.DEATH_RECORDS_MANAGE);
    renderDeathSummary("normal");
    await waitFor(() =>
      expect(screen.getByText(/only applicable for deceased patients/i)).toBeTruthy(),
    );
    expect(screen.queryByRole("button", { name: /create death summary/i })).toBeNull();
  });
});
