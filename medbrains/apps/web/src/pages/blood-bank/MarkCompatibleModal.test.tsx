import type { BloodComponent, CrossmatchRequest } from "@medbrains/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";

const listBloodComponents = vi.fn();
const listCrossmatchRequests = vi.fn();
const updateCrossmatchRequest = vi.fn();
const createCrossmatchRequest = vi.fn();

vi.mock("@/services/bloodBank.service", () => ({
  bloodBankService: {
    listBloodComponents: (...args: unknown[]) => listBloodComponents(...args),
    listCrossmatchRequests: (...args: unknown[]) => listCrossmatchRequests(...args),
    updateCrossmatchRequest: (...args: unknown[]) => updateCrossmatchRequest(...args),
    createCrossmatchRequest: (...args: unknown[]) => createCrossmatchRequest(...args),
  },
}));

vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: () => true,
}));

const { CrossmatchTab } = await import("./crossmatch-tab");
const { MarkCompatibleModal } = await import("./MarkCompatibleModal");

/** Build a realistic testing-state crossmatch request fixture. */
function makeCrossmatch(over: Partial<CrossmatchRequest> = {}): CrossmatchRequest {
  return {
    id: "xm-1",
    tenant_id: "t-1",
    patient_id: "pat-1",
    blood_group: "O+",
    component_type: "prbc",
    units_requested: 1,
    status: "testing",
    created_at: "2026-12-14T00:00:00Z",
    updated_at: "2026-12-14T00:00:00Z",
    ...over,
  };
}

/** Build an available blood component fixture. */
function makeComponent(over: Partial<BloodComponent> = {}): BloodComponent {
  return {
    id: "comp-prbc-1",
    tenant_id: "t-1",
    donation_id: "don-1",
    bag_number: "BAG-PRBC-01",
    component_type: "prbc",
    blood_group: "O+",
    volume_ml: 350,
    collection_date: "2026-12-10",
    expiry_at: "2027-01-15T00:00:00Z",
    status: "available",
    created_at: "2026-12-10T00:00:00Z",
    updated_at: "2026-12-10T00:00:00Z",
    ...over,
  };
}

describe("MarkCompatibleModal and CrossmatchTab web path (#5982)", () => {
  beforeEach(() => {
    listBloodComponents.mockReset();
    listCrossmatchRequests.mockReset();
    updateCrossmatchRequest.mockReset();
    createCrossmatchRequest.mockReset();
  });

  it("filters available units to the requested component_type and submits component_id", async () => {
    const user = userEvent.setup();
    const request = makeCrossmatch();
    listCrossmatchRequests.mockResolvedValue({
      data: [request],
      meta: { total: 1, page: 1, limit: 50 },
    });
    listBloodComponents.mockResolvedValue([
      makeComponent({ id: "comp-prbc-1", bag_number: "BAG-PRBC-01", component_type: "prbc" }),
      makeComponent({ id: "comp-ffp-1", bag_number: "BAG-FFP-99", component_type: "ffp" }),
    ]);
    updateCrossmatchRequest.mockResolvedValue({
      ...request,
      status: "compatible",
      result: "compatible",
      component_id: "comp-prbc-1",
    });

    render(<CrossmatchTab />);
    await user.click(await screen.findByRole("button", { name: "Compatible" }));
    expect(await screen.findByText("Link compatible blood unit")).toBeInTheDocument();
    expect(updateCrossmatchRequest).not.toHaveBeenCalled();

    await user.click(await screen.findByPlaceholderText("Select bag"));
    expect(await screen.findByText(/BAG-PRBC-01/)).toBeInTheDocument();
    expect(screen.queryByText(/BAG-FFP-99/)).not.toBeInTheDocument();

    await user.click(screen.getByText(/BAG-PRBC-01/));
    await user.click(screen.getByRole("button", { name: "Mark compatible" }));
    await waitFor(() => {
      expect(updateCrossmatchRequest).toHaveBeenCalledWith("xm-1", {
        status: "compatible",
        result: "compatible",
        component_id: "comp-prbc-1",
      });
    });
  });

  it("warns and disables submission when no matching available units exist", async () => {
    listBloodComponents.mockResolvedValue([
      makeComponent({ id: "comp-ffp-1", component_type: "ffp" }),
    ]);
    const onConfirm = vi.fn();
    render(
      <MarkCompatibleModal
        request={makeCrossmatch()}
        opened
        onClose={vi.fn()}
        onConfirm={onConfirm}
        loading={false}
      />,
    );
    expect(await screen.findByText("No matching available units")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark compatible" })).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("refuses submission without selecting a unit", async () => {
    const user = userEvent.setup();
    listBloodComponents.mockResolvedValue([makeComponent()]);
    const onConfirm = vi.fn();
    render(
      <MarkCompatibleModal
        request={makeCrossmatch()}
        opened
        onClose={vi.fn()}
        onConfirm={onConfirm}
        loading={false}
      />,
    );
    const submitBtn = await screen.findByRole("button", { name: "Mark compatible" });
    await waitFor(() => expect(submitBtn).toBeEnabled());
    await user.click(submitBtn);
    expect(await screen.findByText("Select the compatible blood unit")).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows QueryError with retry instead of empty-stock warning when unit fetch fails", async () => {
    const user = userEvent.setup();
    listBloodComponents
      .mockRejectedValueOnce(new Error("Network offline"))
      .mockResolvedValueOnce([makeComponent()]);
    const onConfirm = vi.fn();
    render(
      <MarkCompatibleModal
        request={makeCrossmatch()}
        opened
        onClose={vi.fn()}
        onConfirm={onConfirm}
        loading={false}
      />,
    );
    expect(await screen.findByText("Could not load available blood units")).toBeInTheDocument();
    expect(screen.queryByText("No matching available units")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark compatible" })).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /retry|try again/i }));
    await waitFor(() => {
      expect(listBloodComponents).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "Mark compatible" })).toBeEnabled();
    });
  });

  it("resets selection and calls onClose when Cancel is clicked", async () => {
    const user = userEvent.setup();
    listBloodComponents.mockResolvedValue([makeComponent()]);
    const onClose = vi.fn();
    render(
      <MarkCompatibleModal
        request={makeCrossmatch()}
        opened
        onClose={onClose}
        onConfirm={vi.fn()}
        loading={false}
      />,
    );
    await user.click(await screen.findByPlaceholderText("Select bag"));
    await user.click(await screen.findByText(/BAG-PRBC-01/));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("triggers Start Testing and Incompatible actions from CrossmatchRowActions", async () => {
    const user = userEvent.setup();
    const requestedRow = makeCrossmatch({ id: "xm-req", status: "requested" });
    const testingRow = makeCrossmatch({ id: "xm-tst", status: "testing" });
    listCrossmatchRequests.mockResolvedValue({
      data: [requestedRow, testingRow],
      meta: { total: 2, page: 1, limit: 50 },
    });
    updateCrossmatchRequest.mockResolvedValue({ ...requestedRow, status: "testing" });

    render(<CrossmatchTab />);
    await user.click(await screen.findByRole("button", { name: "Start Testing" }));
    await waitFor(() => {
      expect(updateCrossmatchRequest).toHaveBeenCalledWith("xm-req", { status: "testing" });
    });

    await user.click(await screen.findByRole("button", { name: "Incompatible" }));
    await waitFor(() => {
      expect(updateCrossmatchRequest).toHaveBeenCalledWith("xm-tst", {
        status: "incompatible",
        result: "incompatible",
      });
    });
  });

  it("does not query available blood components when closed or without a request", () => {
    render(
      <MarkCompatibleModal
        request={makeCrossmatch()}
        opened={false}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
        loading={false}
      />,
    );
    expect(listBloodComponents).not.toHaveBeenCalled();

    render(
      <MarkCompatibleModal
        request={null}
        opened
        onClose={vi.fn()}
        onConfirm={vi.fn()}
        loading={false}
      />,
    );
    expect(listBloodComponents).not.toHaveBeenCalled();
  });

  it("hides mutation buttons in CrossmatchRowActions when user lacks create permission", async () => {
    const request = makeCrossmatch({ id: "xm-ro", status: "testing" });
    const { CrossmatchRowActions } = await import("./MarkCompatibleModal");
    render(
      <CrossmatchRowActions
        row={request}
        canCreate={false}
        onStartTesting={vi.fn()}
        onMarkCompatible={vi.fn()}
        onMarkIncompatible={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Compatible" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Incompatible" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start Testing" })).not.toBeInTheDocument();
  });

  it("displays formatted patient blood group and requested component type in modal prompt", async () => {
    listBloodComponents.mockResolvedValue([
      makeComponent({ blood_group: "AB-", component_type: "ffp", bag_number: "BAG-FFP-07" }),
    ]);
    render(
      <MarkCompatibleModal
        request={makeCrossmatch({ blood_group: "AB-", component_type: "ffp" })}
        opened
        onClose={vi.fn()}
        onConfirm={vi.fn()}
        loading={false}
      />,
    );
    expect(await screen.findByText(/Patient group AB-/i)).toBeInTheDocument();
    expect(screen.getByText(/requested FFP/i)).toBeInTheDocument();
  });
});
