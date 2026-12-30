/** Tests for AI Hospital Discovery prompt parsing, 1-click presets, and Copilot bar (CP-2b.1). */
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { AiCopilotBar } from "./ai-copilot-bar";
import { HOSPITAL_PRESETS, parseHospitalPrompt } from "./ai-discovery";

describe("AI hospital discovery", () => {
  it("parses beds, ICU, OTs, campuses, substrate, and clinical flags from plain English", () => {
    const parsed = parseHospitalPrompt(
      "2-campus 180-bed hospital with 24 ICU beds, 5 OTs, 24x7 ER, pharmacy, lab, PACS, blood bank on Azure",
    );
    expect(parsed.values.campuses).toBe(2);
    expect(parsed.values.total_beds).toBe(180);
    expect(parsed.values.icu_beds).toBe(24);
    expect(parsed.values.ot_rooms).toBe(5);
    expect(parsed.values.substrate).toBe("cloud_azure");
    expect(parsed.values.has_inhouse_pharmacy).toBe(true);
    expect(parsed.values.has_inhouse_lab).toBe(true);
    expect(parsed.values.has_radiology_pacs).toBe(true);
    expect(parsed.values.operates_blood_bank).toBe(true);
    expect(parsed.values.has_24x7_emergency).toBe(true);

    const airGap = parseHospitalPrompt("Sovereign air-gap trauma hospital with 90 beds");
    expect(airGap.values.substrate).toBe("sovereign_air_gap");
    expect(airGap.values.total_beds).toBe(90);

    const clinic = parseHospitalPrompt("Small outpatient clinic on AWS");
    expect(clinic.values.total_beds).toBe(0);
    expect(clinic.values.has_radiology_pacs).toBe(false);
    expect(clinic.values.has_24x7_emergency).toBe(false);
    expect(clinic.values.substrate).toBe("cloud_aws");

    const doctor = parseHospitalPrompt("Doctor-led 50-bed hospital");
    expect(doctor.values.has_radiology_pacs).toBeUndefined();
  });

  it("applies AI prompt and 1-click preset via AiCopilotBar", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    render(<AiCopilotBar busy={false} canEvaluate={true} onApplyProfile={onApply} />);

    await user.type(
      screen.getByLabelText(/describe your hospital/i),
      "120-bed hospital with 16 ICU beds on bare metal",
    );
    await user.click(screen.getByRole("button", { name: /auto-configure/i }));

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0]).toMatchObject({
      total_beds: 120,
      icu_beds: 16,
      substrate: "bare_metal",
    });
    expect(onApply.mock.calls[0][1]).toBe(true);

    await user.click(screen.getByRole("button", { name: /sovereign air-gap/i }));
    expect(onApply).toHaveBeenCalledTimes(2);
    expect(onApply.mock.calls[1][0]).toMatchObject(HOSPITAL_PRESETS[2].values);
  });
});
