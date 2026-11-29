import axe from "axe-core";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { VitalsRecorder } from "./VitalsRecorder";

vi.mock("@/services/clinicalSupport.service", () => ({
  clinicalSupportService: { listClinicalDisplaySettings: vi.fn().mockResolvedValue([]) },
}));

describe("the vitals recorder is usable without sight of the screen", () => {
  it("names every number field by its vital and unit, and describes its normal range", () => {
    render(<VitalsRecorder />);
    for (const name of [/pulse/i, /spo2|oxygen/i, /respiratory/i, /temperature/i, /weight/i]) {
      expect(screen.getByRole("textbox", { name })).toHaveAccessibleName();
    }
    expect(screen.getByRole("textbox", { name: /pulse/i })).toHaveAccessibleName(/bpm/);
    expect(screen.getByRole("textbox", { name: /pulse/i })).toHaveAccessibleDescription(/51–90/);
  });

  it("announces a reading's status as it is typed", async () => {
    render(<VitalsRecorder />);
    await userEvent.type(screen.getByRole("textbox", { name: /pulse/i }), "131");
    const statuses = screen.getAllByRole("status");
    expect(statuses.some((s) => /pulse.*critical high/i.test(s.textContent ?? ""))).toBe(true);
  });

  it("has no WCAG 2.2 A or AA violations axe can find in the DOM", async () => {
    const { container } = render(<VitalsRecorder />);
    const result = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      // jsdom has no layout, so contrast is checked by the e2e theme sweep instead.
      rules: { "color-contrast": { enabled: false } },
    });
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });

  it("says in words that a blood pressure of 70/40 is critical", async () => {
    render(<VitalsRecorder />);
    await userEvent.type(screen.getByTestId("bp-systolic"), "70");
    expect(screen.queryByText(/: Critical low$/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByTestId("bp-diastolic"), "40");
    expect(screen.getByText(/pressure: Critical low$/i)).toBeInTheDocument();
  });

  it("names both a low systolic and a high diastolic, so 110/90 is not just 'High'", async () => {
    render(<VitalsRecorder />);
    await userEvent.type(screen.getByTestId("bp-systolic"), "110");
    await userEvent.type(screen.getByTestId("bp-diastolic"), "90");
    expect(screen.getByText("Low systolic · High diastolic")).toBeInTheDocument();
  });
});
