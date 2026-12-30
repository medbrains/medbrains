import { BLOOD_GROUP_OPTIONS } from "@medbrains/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";

const listUsers = vi.fn();
const startBedsideTransfusion = vi.fn();
const listBedsideTransfusions = vi.fn();
const completeBedsideTransfusion = vi.fn();

vi.mock("@/services/adminAccess.service", () => ({
  adminAccessService: {
    listUsers: (...args: unknown[]) => listUsers(...args),
  },
}));

vi.mock("@/services/ipd.service", () => ({
  ipdService: {
    startBedsideTransfusion: (...args: unknown[]) => startBedsideTransfusion(...args),
    listBedsideTransfusions: (...args: unknown[]) => listBedsideTransfusions(...args),
    completeBedsideTransfusion: (...args: unknown[]) => completeBedsideTransfusion(...args),
  },
}));

vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: () => true,
  useAuthStore: (selector: (s: { user: { id: string } }) => unknown) =>
    selector({ user: { id: "nurse-1" } }),
}));

const { StartTransfusionModal } = await import("./StartTransfusionModal");
const { BedsideTransfusionsPanel } = await import("./BedsideTransfusionsPanel");

describe("Unified canonical blood_group picker on bedside transfusions (#5963)", () => {
  beforeEach(() => {
    listUsers.mockReset();
    startBedsideTransfusion.mockReset();
    listBedsideTransfusions.mockReset();
    completeBedsideTransfusion.mockReset();
  });

  it("displays canonical BLOOD_GROUP_OPTIONS labels and submits canonical enum value", async () => {
    const user = userEvent.setup();
    listUsers.mockResolvedValue([
      { id: "nurse-1", full_name: "Current Nurse" },
      { id: "nurse-2", full_name: "Second Checker Nurse" },
    ]);
    startBedsideTransfusion.mockResolvedValue({ id: "tx-1" });

    render(<StartTransfusionModal admissionId="adm-1" opened onClose={vi.fn()} />);

    await user.type(await screen.findByLabelText(/Patient wristband/i), "RH-000102");

    await user.click(screen.getByRole("combobox", { name: /^Product/i }));
    await user.click(await screen.findByText("PRBC"));

    await user.click(screen.getByRole("combobox", { name: /Unit blood group/i }));
    for (const opt of BLOOD_GROUP_OPTIONS) {
      expect(await screen.findByText(opt.label)).toBeInTheDocument();
    }
    await user.click(screen.getByText("O+"));

    await user.type(screen.getByLabelText(/Bag number/i), "BAG-PRBC-09");
    const expiryInput = screen.getByLabelText(/Expiry on bag/i);
    await user.click(expiryInput);
    await user.type(expiryInput, "2027-01-15");

    await user.click(screen.getByRole("combobox", { name: /Second nurse who checked/i }));
    await user.click(await screen.findByText("Second Checker Nurse"));

    await user.click(screen.getByLabelText(/Compatibility label matches/i));
    await user.click(screen.getByLabelText(/Transfusion consent is on file/i));

    await user.click(screen.getByRole("button", { name: "Start transfusion" }));

    await waitFor(() => {
      expect(startBedsideTransfusion).toHaveBeenCalledWith(
        "adm-1",
        expect.objectContaining({
          wristband_uhid: "RH-000102",
          product_type: "prbc",
          blood_group: "o_positive",
          bag_number: "BAG-PRBC-09",
          product_verified_by_id: "nurse-2",
          crossmatch_compatible: true,
          consent_on_file: true,
        }),
      );
    });
  });

  it("renders canonical blood_group enum values as human ABO/Rh labels in BedsideTransfusionsPanel", async () => {
    listBedsideTransfusions.mockResolvedValue([
      {
        id: "tx-1",
        bag_number: "BAG-PRBC-09",
        product_type: "prbc",
        blood_group: "o_positive",
        rh_factor: "+",
        transfusion_start_time: "2026-12-14T10:00:00Z",
        transfusion_end_time: null,
        adverse_reaction: false,
        reaction_type: null,
        started_by_id: "nurse-1",
      },
      {
        id: "tx-2",
        bag_number: "BAG-FFP-03",
        product_type: "ffp",
        blood_group: "ab_negative",
        rh_factor: null,
        transfusion_start_time: "2026-12-14T11:00:00Z",
        transfusion_end_time: null,
        adverse_reaction: false,
        reaction_type: null,
        started_by_id: "nurse-1",
      },
    ]);

    render(<BedsideTransfusionsPanel admissionId="adm-1" />);

    expect(await screen.findByText("PRBC · O+")).toBeInTheDocument();
    expect(screen.getByText("FFP · AB-")).toBeInTheDocument();
    expect(screen.queryByText(/o_positive/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ab_negative/)).not.toBeInTheDocument();
  });
});
