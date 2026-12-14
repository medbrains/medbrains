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
    blood_group: "o_pos",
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
    blood_group: "o_pos",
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

    const compatibleBtn = await screen.findByRole("button", { name: "Compatible" });
    await user.click(compatibleBtn);

    expect(await screen.findByText("Link compatible blood unit")).toBeInTheDocument();
    expect(updateCrossmatchRequest).not.toHaveBeenCalled();

    const selectInput = await screen.findByPlaceholderText("Select bag");
    await user.click(selectInput);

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
      makeComponent({ id: "comp-ffp-1", bag_number: "BAG-FFP-99", component_type: "ffp" }),
    ]);
    const onConfirm = vi.fn();
    render(
      <MarkCompatibleModal
        request={makeCrossmatch({ component_type: "prbc" })}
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
});
