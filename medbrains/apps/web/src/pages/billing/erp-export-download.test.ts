import { describe, expect, it } from "vitest";
import { parseErpExportPayload } from "./erp-export-download";

describe("parseErpExportPayload", () => {
  it("extracts valid TallyPrime XML export payloads", () => {
    const parsed = parseErpExportPayload({
      format: "tally_xml",
      filename: "medbrains-tally-2026-12.xml",
      mime_type: "application/xml;charset=utf-8",
      content: "<ENVELOPE></ENVELOPE>",
      voucher_count: 12,
      total_debit: "54000.00",
      total_credit: "54000.00",
      balanced: true,
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.filename).toBe("medbrains-tally-2026-12.xml");
    expect(parsed?.balanced).toBe(true);
    expect(parsed?.voucher_count).toBe(12);
  });

  it("returns null for legacy stub payloads without downloadable content", () => {
    expect(
      parseErpExportPayload({
        target: "tally",
        note: "ERP API integration pending",
      }),
    ).toBeNull();
    expect(parseErpExportPayload(null)).toBeNull();
  });
});
