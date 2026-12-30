import { billingInsuranceSchemeTypeValues } from "@medbrains/schemas";
import { describe, expect, it } from "vitest";
import { normalizeInstallment, paginateSlice } from "./billing-tab-helpers";
import { isBillingTab } from "./shared";

describe("billing tab validation & helpers", () => {
  it("recognizes installments and gst-tds as valid billing tabs", () => {
    expect(isBillingTab("installments")).toBe(true);
    expect(isBillingTab("gst-tds")).toBe(true);
    expect(isBillingTab("nonexistent")).toBe(false);
  });

  it("restricts insurance scheme types to the 6 Postgres enum values", () => {
    expect([...billingInsuranceSchemeTypeValues]).toEqual([
      "private",
      "cghs",
      "echs",
      "pmjay",
      "esis",
      "state_scheme",
    ]);
  });

  it("slices flat arrays cleanly per page", () => {
    const rows = Array.from({ length: 45 }, (_, i) => i + 1);
    expect(paginateSlice(rows, 1)).toHaveLength(20);
    expect(paginateSlice(rows, 2)[0]).toBe(21);
    expect(paginateSlice(rows, 3)).toEqual([41, 42, 43, 44, 45]);
  });

  it("normalizes empty numeric installment fields without sending NaN or blank strings", () => {
    const out = normalizeInstallment({
      invoice_id: "  inv-1  ",
      installment_count: "" as unknown as number,
      frequency: "monthly",
      interest_rate: "" as unknown as number,
      penalty_rate: "" as unknown as number,
      notes: "",
    });
    expect(out.invoice_id).toBe("inv-1");
    expect(out.installment_count).toBe(3);
    expect(out.interest_rate).toBe(0);
    expect(out.penalty_rate).toBe(0);
  });
});
