import type { TriageAssessment, TriageVitalsInput, Vital } from "@medbrains/types";
import { P } from "@medbrains/types";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { buildTriageVitalsInput, triageBadgeMeta } from "./triage-hitl-strip";

const SAMPLE_VITAL: Vital = {
  id: "vit-1",
  tenant_id: "ten-1",
  encounter_id: "enc-1",
  temperature: "38.6",
  pulse: 118,
  systolic_bp: 122,
  diastolic_bp: 80,
  respiratory_rate: 18,
  spo2: 97,
  weight_kg: "68",
  height_cm: "172",
  head_circumference_cm: null,
  bmi: "23.0",
  notes: null,
  recorded_by: "usr-1",
  recorded_at: "2026-12-17T10:00:00Z",
  created_at: "2026-12-17T10:00:00Z",
};

const classifyOpdTriage = vi.fn<(data: TriageVitalsInput) => Promise<TriageAssessment>>();

vi.mock("@medbrains/api/modules/opd", () => ({
  opdApi: {
    classifyOpdTriage: (data: TriageVitalsInput) => classifyOpdTriage(data),
  },
}));

let grantedPerms = new Set<string>([P.OPD.VITALS_CREATE]);
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (perm: string) => grantedPerms.has(perm),
}));

const { OpdTriageHitlStrip } = await import("./triage-hitl-strip");

describe("OpdTriageHitlStrip", () => {
  beforeEach(() => {
    grantedPerms = new Set([P.OPD.VITALS_CREATE]);
    classifyOpdTriage.mockReset();
  });

  it("converts vital fields to API payload and maps all three acuity tiers", () => {
    expect(buildTriageVitalsInput(SAMPLE_VITAL, true)).toEqual({
      spo2_pct: 97,
      systolic_bp: 122,
      heart_rate: 118,
      temp_tenths_c: 386,
      red_flag_symptom: true,
    });
    expect(
      buildTriageVitalsInput({ ...SAMPLE_VITAL, temperature: null }, false).temp_tenths_c,
    ).toBeNull();
    expect(triageBadgeMeta("RedImmediate").tone).toBe("danger");
    expect(triageBadgeMeta("YellowUrgent").tone).toBe("warning");
    expect(triageBadgeMeta("GreenRoutine").tone).toBe("success");
  });

  it("hides completely without opd.vitals.create permission", () => {
    grantedPerms = new Set();
    render(<OpdTriageHitlStrip latestVital={SAMPLE_VITAL} />);
    expect(screen.queryByRole("button", { name: /Classify Triage/i })).toBeNull();
  });

  it("classifies red-flag escalation and requires clinician HITL acknowledgement", async () => {
    classifyOpdTriage.mockResolvedValueOnce({
      acuity: "RedImmediate",
      reason: "red-flag presenting symptom reported",
      escalate_immediately: true,
    });
    const user = userEvent.setup();
    render(<OpdTriageHitlStrip latestVital={SAMPLE_VITAL} />);

    await user.click(screen.getByRole("checkbox", { name: /Red-flag symptom/i }));
    await user.click(screen.getByRole("button", { name: /Classify Triage/i }));

    await waitFor(() =>
      expect(classifyOpdTriage).toHaveBeenCalledWith({
        spo2_pct: 97,
        systolic_bp: 122,
        heart_rate: 118,
        temp_tenths_c: 386,
        red_flag_symptom: true,
      }),
    );

    expect(await screen.findByText("Immediate clinical escalation required")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Acknowledge Escalation/i }));
    expect(await screen.findByText("Clinician acknowledged")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Clear/i }));
    expect(screen.queryByText("Clinician acknowledged")).toBeNull();
  });

  it("classifies routine/urgent vitals cleanly with non-escalation button", async () => {
    classifyOpdTriage.mockResolvedValueOnce({
      acuity: "YellowUrgent",
      reason: "high fever: temp >= 38.3 C",
      escalate_immediately: false,
    });
    const user = userEvent.setup();
    render(<OpdTriageHitlStrip latestVital={SAMPLE_VITAL} />);

    await user.click(screen.getByRole("button", { name: /Classify Triage/i }));
    expect(await screen.findByText("Yellow — Urgent")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Acknowledge Triage/i })).toBeInTheDocument();
  });

  it("shows honest danger alert when triage classification fails", async () => {
    classifyOpdTriage.mockRejectedValueOnce(new Error("SpO2 out of physiological range"));
    const user = userEvent.setup();
    render(<OpdTriageHitlStrip latestVital={SAMPLE_VITAL} />);

    await user.click(screen.getByRole("button", { name: /Classify Triage/i }));
    expect(await screen.findByText("Triage classification failed")).toBeInTheDocument();
    expect(screen.getByText("SpO2 out of physiological range")).toBeInTheDocument();
  });
});
