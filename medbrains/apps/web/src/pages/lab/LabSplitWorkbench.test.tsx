import { MantineProvider } from "@mantine/core";
import type { LabOrder, LabTestCatalog } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LabSplitWorkbench } from "./LabSplitWorkbench";
import {
  filterWorkbenchOrders,
  isUrgentLabOrder,
  stepSelectedOrderId,
} from "./lab-workbench-helpers";

const mockNavigate = vi.fn();
vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useNavigate: () => mockNavigate,
}));

const ORDERS = [
  {
    id: "ord-stat",
    patient_id: "pat-1",
    test_id: "tst-k",
    priority: "stat",
    status: "processing",
    created_at: "2026-12-21T08:00:00Z",
  },
  {
    id: "ord-routine",
    patient_id: "pat-2",
    test_id: "tst-cbc",
    priority: "routine",
    status: "ordered",
    created_at: "2026-12-21T08:15:00Z",
  },
] as LabOrder[];

const TESTS = new Map<string, LabTestCatalog>([
  ["tst-k", { id: "tst-k", name: "Serum Potassium" } as LabTestCatalog],
  ["tst-cbc", { id: "tst-cbc", name: "Complete Blood Count" } as LabTestCatalog],
]);

const PATIENTS = new Map([
  ["pat-1", { id: "pat-1", first_name: "Ramesh", last_name: "Kumar", uhid: "MB-00412" }],
  ["pat-2", { id: "pat-2", first_name: "Ananya", last_name: "Rao", uhid: "MB-00413" }],
]);

/** Wraps workbench tests with Mantine, React Query, and Router providers. */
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

describe("LabSplitWorkbench STAT toggle & keyboard navigation", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("identifies STAT/Urgent orders and steps queue selection with bounds", () => {
    expect(isUrgentLabOrder({ priority: "stat" })).toBe(true);
    expect(isUrgentLabOrder({ priority: "urgent" })).toBe(true);
    expect(isUrgentLabOrder({ priority: "routine" })).toBe(false);
    expect(filterWorkbenchOrders(ORDERS, true).map((o) => o.id)).toEqual(["ord-stat"]);
    expect(stepSelectedOrderId(ORDERS, "ord-stat", 1)).toBe("ord-routine");
    expect(stepSelectedOrderId(ORDERS, "ord-routine", 1)).toBe("ord-routine");
    expect(stepSelectedOrderId(ORDERS, "ord-routine", -1)).toBe("ord-stat");
    expect(stepSelectedOrderId([], null, 1)).toBeNull();
  });

  it("filters STAT/Urgent in 1 click and navigates queue via ArrowDown, ArrowUp, and Enter", () => {
    wrap(
      <LabSplitWorkbench
        orders={ORDERS}
        columns={[]}
        patientsById={PATIENTS}
        testsById={TESTS}
        loading={false}
        error={null}
        onRetry={vi.fn()}
        canPrintReports
        canCreateOrder
        page={1}
        totalPages={1}
        onPageChange={vi.fn()}
      />,
    );

    expect(screen.getByText("STAT / Urgent (1)")).toBeTruthy();
    const firstRow = screen.getByRole("button", { name: /STAT.*Serum Potassium/i });
    fireEvent.keyDown(firstRow, { key: "ArrowDown" });
    const secondRow = screen.getByRole("button", { name: /ROUTINE.*Complete Blood Count/i });
    expect(secondRow.getAttribute("data-selected")).toBe("true");
    fireEvent.keyDown(secondRow, { key: "ArrowUp" });
    expect(firstRow.getAttribute("data-selected")).toBe("true");
    fireEvent.keyDown(firstRow, { key: "Enter" });
    expect(mockNavigate).toHaveBeenCalledWith("/lab/orders/ord-stat");

    fireEvent.click(screen.getByText("STAT / Urgent (1)"));
    expect(screen.queryByText("Complete Blood Count")).toBeNull();
  });

  it("shows empty STAT state with 1-click reset when no urgent orders exist", () => {
    wrap(
      <LabSplitWorkbench
        orders={[ORDERS[1] as LabOrder]}
        columns={[]}
        patientsById={PATIENTS}
        testsById={TESTS}
        loading={false}
        error={null}
        onRetry={vi.fn()}
        canPrintReports={false}
        canCreateOrder={false}
        page={1}
        totalPages={1}
        onPageChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("STAT / Urgent (0)"));
    expect(screen.getByText("No STAT or urgent orders on this page.")).toBeTruthy();
    fireEvent.click(screen.getByText("Show all orders"));
    expect(screen.getAllByText("Complete Blood Count").length).toBeGreaterThan(0);
  });
});
