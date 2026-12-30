import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { DistributorBillImportModal } from "./DistributorBillImportModal";
import {
  computeSchemeEffectiveUnitCost,
  normalizeRackLocation,
  parseDistributorBillCsv,
} from "./marg-parity";
import { SchemeCostCalculator } from "./SchemeCostCalculator";

const HDR = "item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn";

describe("Pharmacy SchemeCostCalculator, DistributorBillImportModal, and Marg safety bounds", () => {
  it("computes 10+1 scheme cost and shows fail-closed badge on invalid billed qty", async () => {
    const user = userEvent.setup();
    render(<SchemeCostCalculator />);
    expect(screen.getByText("Effective: 100.0000 / unit")).toBeInTheDocument();
    const billed = screen.getByLabelText("Billed Qty");
    await user.clear(billed);
    await user.type(billed, "0");
    expect(screen.getByText("Check inputs")).toBeInTheDocument();
  });
  it("normalizes rack-shelf-bin codes live and flags invalid format on bad input", async () => {
    const user = userEvent.setup();
    render(<SchemeCostCalculator />);
    expect(screen.getByText("R01-S02-B04")).toBeInTheDocument();
    const input = screen.getByLabelText(/Shelf Location/);
    await user.clear(input);
    await user.type(input, "bad-code");
    expect(screen.getByText("Invalid format")).toBeInTheDocument();
  });
  it("stages validated sample distributor rows with tax summary and invokes callbacks", async () => {
    const [onImport, onClose, user] = [vi.fn(), vi.fn(), userEvent.setup()];
    render(<DistributorBillImportModal opened onClose={onClose} onImportRows={onImport} />);
    expect(screen.getByText("Taxable: 1890.00")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stage 2 invoice line(s)" }));
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("fails closed in DistributorBillImportModal when distributor bills PTR above MRP", async () => {
    const [onImport, user] = [vi.fn(), userEvent.setup()];
    render(<DistributorBillImportModal opened onClose={vi.fn()} onImportRows={onImport} />);
    const ta = screen.getByLabelText("Distributor CSV rows");
    await user.clear(ta);
    await user.type(ta, `${HDR}\nCefixime,B1,2027-01-01,10,0,50,60,12,3004`);
    expect(screen.getByText("1 validation error(s)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stage 0 invoice line(s)" })).toBeDisabled();
    expect(onImport).not.toHaveBeenCalled();
  });
  it("rejects out-of-bounds scheme inputs (NaN, negative, >100% discount, fractional qty)", () => {
    expect(computeSchemeEffectiveUnitCost(Number.NaN, 10, 1, 0)).toBeNull();
    expect(computeSchemeEffectiveUnitCost(-5, 10, 1, 0)).toBeNull();
    expect(computeSchemeEffectiveUnitCost(100, 10.5, 1, 0)).toBeNull();
    expect(computeSchemeEffectiveUnitCost(100, 10, -1, 0)).toBeNull();
    expect(computeSchemeEffectiveUnitCost(100, 10, 1, 101)).toBeNull();
    expect(computeSchemeEffectiveUnitCost(100, 10, 1, -0.1)).toBeNull();
  });
  it("enforces rack-shelf-bin segment count, charset, and 16-char length bounds", () => {
    expect(normalizeRackLocation("r01:s02:b_04")).toBe("R01-S02-B_04");
    expect(normalizeRackLocation("R01--B01")).toBeNull();
    expect(normalizeRackLocation(`${"A".repeat(17)}-S01-B01`)).toBeNull();
    expect(normalizeRackLocation("R01-S02-B03-X04")).toBeNull();
  });
  it("rejects empty CSV, wrong header, wrong columns, missing HSN, and negative GST", () => {
    expect(parseDistributorBillCsv("   ").errors[0]).toMatch(/Paste a distributor CSV/);
    expect(parseDistributorBillCsv("wrong,header\n1,2").errors[0]).toMatch(/header must be/);
    expect(parseDistributorBillCsv(`${HDR}\nOnly,Three,Cols`).errors[0]).toMatch(/9 columns/);
    expect(parseDistributorBillCsv(`${HDR}\nDrug,B1,2027-01-01,10,0,50,40,12,`).errors[0]).toMatch(
      /required/,
    );
    expect(
      parseDistributorBillCsv(`${HDR}\nDrug,B1,2027-01-01,10,0,50,40,-5,3004`).errors[0],
    ).toMatch(/invalid numeric/);
  });
  it("accumulates mixed GST slabs and quoted item names accurately", () => {
    const csv = `${HDR}\n"ORS Powder, 21g",ORS1,2027-05-01,10,0,25,20,5,3004\n"Azithromycin, 500mg",AZ1,2027-06-01,5,1,120,80,12,3004`;
    expect(parseDistributorBillCsv(csv)).toMatchObject({
      errors: [],
      taxableTotal: 600,
      taxTotal: 58,
      grandTotal: 658,
    });
  });
});
