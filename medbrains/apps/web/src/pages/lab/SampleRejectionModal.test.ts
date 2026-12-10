import { describe, expect, it } from "vitest";
import { formatRejectionReason, PRE_ANALYTICAL_REJECTION_CODES } from "./SampleRejectionModal";

describe("NABL pre-analytical rejection codes (MB-264)", () => {
  it("exposes all seven required pre-analytical rejection categories", () => {
    const labels = PRE_ANALYTICAL_REJECTION_CODES.map((c) => c.label);
    expect(labels).toEqual([
      "Hemolyzed",
      "Lipemic",
      "Clotted",
      "QNS",
      "Unlabeled",
      "Wrong Tube",
      "Delayed Transport",
    ]);
  });

  it("formats rejection code with and without free-text clinical notes", () => {
    expect(formatRejectionReason("HEM", "")).toBe("[HEM] Hemolyzed");
    expect(formatRejectionReason("QNS", "  only 0.4 mL received  ")).toBe(
      "[QNS] QNS: only 0.4 mL received",
    );
  });
});
