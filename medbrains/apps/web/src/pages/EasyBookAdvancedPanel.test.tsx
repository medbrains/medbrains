import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { EasyBookAdvancedPanel } from "./EasyBookAdvancedPanel";
import { DEFAULT_EASYBOOK_OPTIONS, type EasyBookOptions } from "./easybook-ai-guide";

/** Stateful test harness wrapping EasyBookAdvancedPanel for user-event testing. */
function Harness({ onApply }: { onApply?: (dept: string) => void }) {
  const [options, setOptions] = useState<EasyBookOptions>(DEFAULT_EASYBOOK_OPTIONS);
  return (
    <EasyBookAdvancedPanel
      options={options}
      onChange={setOptions}
      onApplyDepartmentHint={onApply}
    />
  );
}

describe("EasyBookAdvancedPanel", () => {
  it("flags urgent emergency symptoms without showing an apply button", async () => {
    render(<Harness />);
    await userEvent.type(
      screen.getByLabelText("AI Health & Specialty Navigator (optional)"),
      "severe chest pain",
    );

    expect(screen.getByText(/Urgent Emergency Warning/i)).toBeTruthy();
    expect(screen.getByText(/dial 108 immediately/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Use / })).toBeNull();
  });

  it("suggests Telehealth for diabetes review and applies department + mode on click", async () => {
    const onApply = vi.fn();
    render(<Harness onApply={onApply} />);
    await userEvent.type(
      screen.getByLabelText("AI Health & Specialty Navigator (optional)"),
      "diabetes HbA1c review",
    );

    expect(screen.getByText(/AI Suggestion: Endocrinology & Diabetology/i)).toBeTruthy();
    await userEvent.click(
      screen.getByRole("button", { name: /Use Endocrinology & Diabetology & Telehealth Video/i }),
    );
    expect(onApply).toHaveBeenCalledWith("Endocrinology & Diabetology");
    expect(screen.getByText(/Telehealth Video link is generated inside HIMS/i)).toBeTruthy();
  });

  it("switches cleanly between B2C ABHA/family fields and B2B corporate/clinic fields", async () => {
    render(<Harness />);
    expect(screen.getByText("+20 Health Points")).toBeTruthy();

    await userEvent.type(
      screen.getByLabelText("ABHA ID or Cashless TPA Name (optional)"),
      "12-3456-7890-1234",
    );
    expect(screen.getByText("+35 Health Points")).toBeTruthy();

    await userEvent.click(screen.getByText("Corporate / Clinic Desk (B2B)"));
    expect(screen.getByLabelText("Organization / Referring Clinic Name")).toBeTruthy();
    expect(
      screen.getByLabelText("Corporate Tariff / Care-Coordination Code (optional)"),
    ).toBeTruthy();
  });
});
