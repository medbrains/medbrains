import { MantineProvider } from "@mantine/core";
import type {
  BillingSummaryResponse,
  InvestigationsResponse,
  MarListRow,
  NursingTask,
} from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IpdRoundsSnapshot, summarizeMarSnapshot } from "./IpdRoundsSnapshot";

const mockListMar = vi.fn<() => Promise<MarListRow[]>>();
const mockInvestigations = vi.fn<() => Promise<InvestigationsResponse>>();
const mockBilling = vi.fn<() => Promise<BillingSummaryResponse>>();

vi.mock("@/services/ipd.service", () => ({
  ipdService: {
    listMar: () => mockListMar(),
    getAdmissionInvestigations: () => mockInvestigations(),
    getAdmissionBillingSummary: () => mockBilling(),
  },
}));

vi.mock("@medbrains/stores", async (orig) => ({
  ...(await orig<typeof import("@medbrains/stores")>()),
  useHasPermission: () => true,
}));

const NOW = new Date("2026-12-21T10:00:00Z").getTime();

const MAR_ROWS = [
  { id: "m1", status: "scheduled", scheduled_at: "2026-12-21T08:00:00Z", is_high_alert: true },
  { id: "m2", status: "scheduled", scheduled_at: "2026-12-21T14:00:00Z", is_high_alert: false },
  { id: "m3", status: "missed", scheduled_at: "2026-12-21T06:00:00Z", is_high_alert: false },
  { id: "m4", status: "given", scheduled_at: "2026-12-21T07:00:00Z", is_high_alert: false },
] as MarListRow[];

const TASKS = [
  { id: "t1", is_completed: false, task_type: "vitals", description: "BP Q4H" },
  { id: "t2", is_completed: true, task_type: "hygiene", description: "Morning care" },
] as NursingTask[];

/** Wraps IpdRoundsSnapshot in Mantine and QueryClient providers. */
function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MantineProvider>,
  );
}

describe("IpdRoundsSnapshot", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("summarizes overdue, due, and high-alert MAR doses accurately", () => {
    expect(summarizeMarSnapshot(MAR_ROWS, NOW)).toEqual({
      total: 4,
      due: 1,
      overdue: 2,
      highAlert: 1,
    });
  });

  it("renders tasks, MAR overdue/high-alert, investigations, and running bill cards", async () => {
    mockListMar.mockResolvedValue(MAR_ROWS);
    mockInvestigations.mockResolvedValue({
      lab_orders: [{ id: "l1" }, { id: "l2" }],
      radiology_orders: [{ id: "r1" }],
    } as unknown as InvestigationsResponse);
    mockBilling.mockResolvedValue({
      total_charges: 45000,
      total_payments: 20000,
      outstanding_balance: 25000,
      charges_by_dept: [],
    } as BillingSummaryResponse);

    wrap(<IpdRoundsSnapshot admissionId="adm-1" tasks={TASKS} />);

    expect(screen.getByText("1 pending")).toBeTruthy();
    expect(await screen.findByText("3 orders")).toBeTruthy();
    expect(await screen.findByText("45000")).toBeTruthy();
    expect(screen.getByText("Balance due")).toBeTruthy();
    expect(await screen.findByText("1 high-alert dose(s) pending")).toBeTruthy();
  });

  it("surfaces honest error tiles when queries fail instead of zeros", async () => {
    mockListMar.mockRejectedValue(new Error("MAR down"));
    mockInvestigations.mockRejectedValue(new Error("Lab down"));
    mockBilling.mockRejectedValue(new Error("Billing down"));

    wrap(<IpdRoundsSnapshot admissionId="adm-1" tasks={[]} />);
    expect(await screen.findAllByText("Unavailable")).toHaveLength(3);
  });
});
