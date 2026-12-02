import type { StoreReturnRow } from "@medbrains/types";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";
import { OnlineReturns } from "./online-returns";

vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useHasPermission: () => true,
}));

const ROW: StoreReturnRow = {
  id: "ret-1",
  store_order_id: "ord-1",
  patient_id: "pat-1",
  reason: "excess",
  note: null,
  status: "acknowledged",
  complaint_code: "GRV-1",
  ack_due_at: "2026-12-01T00:00:00Z",
  resolve_due_at: "2026-12-30T00:00:00Z",
  acknowledged_at: "2026-12-01T00:00:00Z",
  resolved_at: null,
  resolution_note: null,
  credit_note_number: null,
  created_at: "2026-12-01T00:00:00Z",
  lines: [
    {
      id: "line-1",
      drug_name: "Paracetamol 500",
      quantity: 2,
      unit_price: "10.00",
      sealed: null,
      disposition: null,
      reasons: [],
    },
  ],
};

const service = vi.hoisted(() => ({
  listStorefrontReturns: vi.fn(),
  receiveStorefrontReturn: vi.fn(),
}));
vi.mock("@/services/storefront.service", () => ({ storefrontService: service }));

describe("Receive the return", () => {
  it("keeps the seal box ticked and sends sealed: true", async () => {
    service.listStorefrontReturns.mockResolvedValue({ returns: [ROW], patients: [] });
    service.receiveStorefrontReturn.mockResolvedValue({ credit_note_number: "CN-1" });
    const user = userEvent.setup();
    render(<OnlineReturns />);
    await user.click(await screen.findByRole("button", { name: "Receive" }));
    const box = await screen.findByRole("checkbox", { name: /seal unbroken/ });
    // Untick and tick again: a second change is what exposed the bug.
    await user.click(box);
    await user.click(box);
    await user.click(box);
    expect(box).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Receive and refund" }));
    await waitFor(() =>
      expect(service.receiveStorefrontReturn).toHaveBeenCalledWith("ret-1", {
        lines: [{ line_id: "line-1", sealed: true }],
      }),
    );
  });
});
