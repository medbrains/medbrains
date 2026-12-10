import { describe, expect, it } from "vitest";
import {
  computeSchemeEffectiveUnitCost,
  normalizeRackLocation,
  parseDistributorBillCsv,
} from "./marg-parity";

describe("Pharmacy Marg ERP parity helpers (MB-261)", () => {
  it("computes 10+1 and 10+2 scheme effective unit cost with trade discount", () => {
    const tenPlusOne = computeSchemeEffectiveUnitCost(110, 10, 1, 0);
    expect(tenPlusOne?.totalUnits).toBe(11);
    expect(tenPlusOne?.effectiveUnitCost).toBe(100);

    const tenPlusTwo = computeSchemeEffectiveUnitCost(120, 10, 2, 10);
    expect(tenPlusTwo?.netBilled).toBe(1080);
    expect(tenPlusTwo?.effectiveUnitCost).toBe(90);

    expect(computeSchemeEffectiveUnitCost(100, 0, 1, 0)).toBeNull();
  });

  it("normalizes Rack-Shelf-Bin locations and rejects invalid codes", () => {
    expect(normalizeRackLocation(" r01 / s02 / b04 ")).toBe("R01-S02-B04");
    expect(normalizeRackLocation("R01-S02")).toBeNull();
    expect(normalizeRackLocation("R01-S@2-B01")).toBeNull();
  });

  it("parses distributor CSV invoice rows and accumulates tax totals", () => {
    const csv = [
      "item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn",
      '"Paracetamol 500mg, Strip",PCM01,2027-08-31,10,1,35,22,12,30049099',
    ].join("\n");
    const parsed = parseDistributorBillCsv(csv);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.effectiveUnitCost).toBe(20);
    expect(parsed.taxableTotal).toBe(220);
    expect(parsed.taxTotal).toBe(26.4);
    expect(parsed.grandTotal).toBe(246.4);
  });
});
