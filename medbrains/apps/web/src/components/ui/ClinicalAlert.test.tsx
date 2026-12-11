import type { BasketWarning } from "@medbrains/types";
import { describe, expect, it, vi } from "vitest";
import { WarningsPanel } from "@/components/OrderBasket/WarningsPanel";
import { render, screen, userEvent } from "@/test/test-utils";
import { CLINICAL_OVERRIDE_REASONS, ClinicalAlert } from "./ClinicalAlert";

describe("ClinicalAlert", () => {
  it("renders passive tier as a non-blocking advisory with no override controls", () => {
    render(
      <ClinicalAlert tier="passive" title="DUPLICATE_LAB" message="CBC was ordered 2 hours ago." />,
    );
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText("Advisory")).toBeInTheDocument();
    expect(screen.getByText("CBC was ordered 2 hours ago.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm override" })).toBeNull();
  });

  it("requires selecting a structured override reason before enabling confirm on warning tier", async () => {
    const user = userEvent.setup();
    const onOverride = vi.fn();
    render(
      <ClinicalAlert
        tier="warning"
        title="RENAL_DOSE"
        message="eGFR 32 mL/min — reduce Metformin."
        requiredAction="Limit to 500 mg daily"
        onOverride={onOverride}
      />,
    );

    const confirmBtn = screen.getByRole("button", { name: "Confirm override" });
    expect(confirmBtn).toBeDisabled();
    expect(screen.getByText(/Recommended action: Limit to 500 mg daily/)).toBeInTheDocument();

    await user.click(screen.getByPlaceholderText("Select clinical override reason"));
    await user.click(screen.getByText(CLINICAL_OVERRIDE_REASONS[1].label));
    expect(confirmBtn).toBeEnabled();

    await user.type(screen.getByLabelText("Clinical note (optional)"), "Checked serum creatinine");
    await user.click(confirmBtn);

    expect(onOverride).toHaveBeenCalledWith({
      reasonCode: "dose_adjusted_renal",
      reasonLabel: "Dose adjusted for renal function",
      note: "Checked serum creatinine",
    });
    expect(screen.getByText("Override recorded")).toBeInTheDocument();
  });

  it("renders hard-stop without any override controls and states the exact clinical fix", () => {
    const onOverride = vi.fn();
    render(
      <ClinicalAlert
        tier="hard-stop"
        title="ANAPHYLAXIS"
        message="Documented severe penicillin anaphylaxis."
        requiredAction="Remove Amoxicillin and select Azithromycin."
        onOverride={onOverride}
      />,
    );
    expect(screen.getByRole("alert")).toHaveAttribute("aria-live", "assertive");
    expect(screen.getByText("Hard stop")).toBeInTheDocument();
    expect(
      screen.getByText(/Required fix: Remove Amoxicillin and select Azithromycin\./),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm override" })).toBeNull();
    expect(screen.queryByPlaceholderText("Select clinical override reason")).toBeNull();
  });

  it("shows default required fix text on hard-stop when requiredAction is omitted", () => {
    render(<ClinicalAlert tier="hard-stop" title="BLOOD_MISMATCH" message="ABO incompatible." />);
    expect(
      screen.getByText(/Modify or remove the conflicting order to proceed\./),
    ).toBeInTheDocument();
  });

  it("syncs warning override state when selectedReason prop changes or clears", () => {
    const onOverride = vi.fn();
    const { rerender } = render(
      <ClinicalAlert
        tier="warning"
        title="DDI_MOD"
        message="Warfarin + NSAID."
        selectedReason=""
        onOverride={onOverride}
      />,
    );
    expect(screen.queryByText("Override recorded")).toBeNull();
    expect(screen.getByRole("button", { name: "Confirm override" })).toBeDisabled();

    rerender(
      <ClinicalAlert
        tier="warning"
        title="DDI_MOD"
        message="Warfarin + NSAID."
        selectedReason="specialist_approved"
        onOverride={onOverride}
      />,
    );
    expect(screen.getByText("Override recorded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm override" })).toBeEnabled();

    rerender(
      <ClinicalAlert
        tier="warning"
        title="DDI_MOD"
        message="Warfarin + NSAID."
        selectedReason=""
        onOverride={onOverride}
      />,
    );
    expect(screen.queryByText("Override recorded")).toBeNull();
    expect(screen.getByRole("button", { name: "Confirm override" })).toBeDisabled();
  });
});

describe("WarningsPanel", () => {
  it("returns null when warnings are empty", () => {
    render(<WarningsPanel warnings={[]} acknowledged={[]} onAcknowledge={vi.fn()} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("deduplicates warnings and maps WARN, BLOCK, and hard_stop to ClinicalAlert tiers", async () => {
    const user = userEvent.setup();
    const onAcknowledge = vi.fn();
    const warnings: BasketWarning[] = [
      { code: "DUP_ORDER", severity: "WARN", message: "Duplicate CBC.", refs: [0] },
      { code: "DUP_ORDER", severity: "WARN", message: "Duplicate CBC.", refs: [1] },
      { code: "DDI_MOD", severity: "BLOCK", message: "Warfarin + NSAID.", refs: [0] },
      {
        code: "ALLERGY_HARD",
        severity: "BLOCK",
        message: "Anaphylactic allergy.",
        refs: [0],
        detail: { hard_stop: true, required_action: "Switch antibiotic." },
      },
    ];

    render(<WarningsPanel warnings={warnings} acknowledged={[]} onAcknowledge={onAcknowledge} />);
    expect(screen.getAllByText("DUP_ORDER")).toHaveLength(1);
    expect(screen.getByText("Advisory")).toBeInTheDocument();
    expect(screen.getByText("Warning")).toBeInTheDocument();
    expect(screen.getByText("Hard stop")).toBeInTheDocument();
    expect(screen.getByText(/Switch antibiotic\./)).toBeInTheDocument();

    await user.click(screen.getByPlaceholderText("Select clinical override reason"));
    await user.click(screen.getByText("Benefit outweighs risk"));
    await user.click(screen.getByRole("button", { name: "Confirm override" }));
    expect(onAcknowledge).toHaveBeenCalledWith("DDI_MOD", "Benefit outweighs risk");
  });
});
