import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type LabResultDraftRow, LabResultEntryGrid } from "./LabResultEntryGrid";
import {
  computeDeltaPercent,
  evaluateLabAutoverifyReadiness,
  parseReferenceRange,
  suggestLabResultFlag,
  summarizeLabDraftFlags,
} from "./lab-result-flag";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

/** Stateful test harness for LabResultEntryGrid interactions and catalog hydration. */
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
      parseReferenceRange(""),
      parseReferenceRange("10-5"),
    ]).toEqual([{ max: 200 }, { min: 40 }, null, null, null]);
    expect(
      ["4.2", "3.2", "2.1", "5.4", "6.5", "Pos", ""]
        .map((v) => suggestLabResultFlag(v, "3.5-5.0") ?? "-")
        .join(","),
    ).toBe("normal,low,critical_low,high,critical_high,-,-");
    expect([suggestLabResultFlag("150", "< 200"), suggestLabResultFlag("50", ">= 40")]).toEqual([
      "normal",
      "normal",
    ]);
    expect(computeDeltaPercent("6.4", "4.0")).toBe(60);
    expect(computeDeltaPercent("3.0", "4.0")).toBe(-25);
    expect([computeDeltaPercent("4.0", "0"), computeDeltaPercent("Pos", "4.0")]).toEqual([
      null,
      null,
    ]);
    expect(
      summarizeLabDraftFlags([
        { parameter_name: "", value: "6.4", flag: "critical_high" },
        { parameter_name: "Na+", value: "148", flag: "high" },
      ]),
    ).toEqual({ criticalLabels: ["Parameter 6.4"], abnormalCount: 1 });
    expect(evaluateLabAutoverifyReadiness([{ parameter_name: "K+", value: "" }]).status).toBe(
      "incomplete",
    );
    expect(
      evaluateLabAutoverifyReadiness([{ parameter_name: "K+", value: "4.2", flag: "normal" }])
        .status,
    ).toBe("autoverify_eligible");
    expect(
      evaluateLabAutoverifyReadiness([{ parameter_name: "Note", value: "Reactive" }]).status,
    ).toBe("review_required");
    expect(
      evaluateLabAutoverifyReadiness([
        { parameter_name: "K+", value: "6.5", flag: "critical_high" },
      ]).status,
    ).toBe("critical_hold");
  });
  it("hydrates catalog defaults, auto-flags critical values, adds/edits/removes rows, and submits", () => {
    const onSubmit = vi.fn();
    render(<GridHarness onSubmit={onSubmit} />);
    const paramInput = screen.getByPlaceholderText("Haemoglobin") as HTMLInputElement;
    expect(paramInput.value).toBe("Serum Potassium (K+)");
    fireEvent.change(paramInput, { target: { value: "Potassium" } });
    fireEvent.change(screen.getByPlaceholderText("g/dL"), { target: { value: "" } });
    fireEvent.change(screen.getByPlaceholderText("13.0-17.0"), { target: { value: "" } });
    fireEvent.change(screen.getByPlaceholderText("13.0-17.0"), { target: { value: "3.5-5.0" } });
    const valueInput = screen.getByPlaceholderText("13.4");
    expect(screen.getByText("Awaiting values")).toBeTruthy();
    fireEvent.change(valueInput, { target: { value: "4.2" } });
    expect(screen.getByText("Auto-verify eligible")).toBeTruthy();
    fireEvent.change(valueInput, { target: { value: "6.4" } });
    expect(screen.getByText(/Critical value detected/i)).toBeTruthy();
    expect(screen.getByText("Critical hold · IPSG 2")).toBeTruthy();
    expect(screen.getByText("1 critical")).toBeTruthy();
    fireEvent.click(screen.getByPlaceholderText("Auto"));
    fireEvent.click(screen.getByText("abnormal"));
    expect(screen.getByText("Pathologist review")).toBeTruthy();
    expect(screen.getByText("1 abnormal")).toBeTruthy();
    fireEvent.keyDown(valueInput, { key: "Tab" });
    fireEvent.keyDown(valueInput, { key: "Enter" });
    const removeBtns = screen.getAllByLabelText("Remove result row");
    if (removeBtns[1]) fireEvent.click(removeBtns[1]);
    fireEvent.keyDown(valueInput, { key: "Enter", ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
