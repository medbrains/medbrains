import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LabResultDraftRow, LabResultEntryGrid } from "./LabResultEntryGrid";
import { parseReferenceRange, suggestLabResultFlag } from "./lab-result-flag";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

/** Stateful test harness for LabResultEntryGrid interactions and deep-link catalog hydration. */
function GridHarness({ onSubmit }: { onSubmit: () => void }) {
  const [rows, setRows] = useState<LabResultDraftRow[]>([
    { rowId: "r-1", parameter_name: "", value: "" },
  ]);
  const test = { name: "Serum Potassium (K+)", unit: "mEq/L", normal_range: "3.5-5.0" };
  return (
    <MantineProvider>
      <LabResultEntryGrid
        rows={rows}
        test={test}
        pending={false}
        onChangeRows={setRows}
        onAddRow={() =>
          setRows((p) => [...p, { rowId: `r-${p.length + 1}`, parameter_name: "", value: "" }])
        }
        onSubmit={onSubmit}
      />
    </MantineProvider>
  );
}

describe("Lab fast bench auto-flagging & grid", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("parses ranges and suggests live normal/low/high/critical flags", () => {
    expect(parseReferenceRange("13.0-17.0")).toEqual({ min: 13, max: 17 });
    expect([
      parseReferenceRange("< 200"),
      parseReferenceRange(">= 40"),
      parseReferenceRange("See"),
    ]).toEqual([{ max: 200 }, { min: 40 }, null]);
    expect(
      ["4.2", "3.2", "2.1", "5.4", "6.5", "Pos"].map((v) => suggestLabResultFlag(v, "3.5-5.0")),
    ).toEqual(["normal", "low", "critical_low", "high", "critical_high", undefined]);
  });

  it("hydrates catalog defaults, auto-flags critical values, adds rows on Enter, and submits", () => {
    const onSubmit = vi.fn();
    render(<GridHarness onSubmit={onSubmit} />);
    expect((screen.getByPlaceholderText("Haemoglobin") as HTMLInputElement).value).toBe(
      "Serum Potassium (K+)",
    );
    const valueInput = screen.getByPlaceholderText("13.4");
    fireEvent.change(valueInput, { target: { value: "6.4" } });
    expect(screen.getByText("critical high")).toBeTruthy();
    fireEvent.keyDown(valueInput, { key: "Enter" });
    expect(screen.getByText("2 rows")).toBeTruthy();
    fireEvent.click(screen.getByText("Save Results"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
