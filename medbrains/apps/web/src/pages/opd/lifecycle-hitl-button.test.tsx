import type {
  EvaluateOpdLifecycleRequest,
  EvaluateOpdLifecycleResponse,
  OpdLifecycleDecision,
} from "@medbrains/types";
import { P } from "@medbrains/types";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { lifecycleDecisionMeta } from "./lifecycle-hitl-button";

const evaluateOpdLifecycle =
  vi.fn<(data: EvaluateOpdLifecycleRequest) => Promise<EvaluateOpdLifecycleResponse>>();

vi.mock("@medbrains/api/modules/opd", () => ({
  opdApi: {
    evaluateOpdLifecycle: (data: EvaluateOpdLifecycleRequest) => evaluateOpdLifecycle(data),
  },
}));

let grantedPerms = new Set<string>([P.OPD.QUEUE.VIEW]);
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (perm: string) => grantedPerms.has(perm),
}));

const { OpdLifecycleHitlButton } = await import("./lifecycle-hitl-button");

describe("OpdLifecycleHitlButton", () => {
  beforeEach(() => {
    grantedPerms = new Set([P.OPD.QUEUE.VIEW]);
    evaluateOpdLifecycle.mockReset();
  });

  it("maps every OPD lifecycle decision with safe finish eligibility", () => {
    const all: OpdLifecycleDecision[] = [
      "HardBlockedCriticalAlert",
      "AwaitingClinicianSignOff",
      "AutoCloseEncounter",
      "DraftAutoClosePrompt",
      "StayOpenManual",
      "HoldForDiagnostics",
      "QueueZeroFeeReportReview",
      "HoldForPharmacyDispense",
    ];
    expect(all.filter((d) => lifecycleDecisionMeta(d).canApproveFinish)).toEqual([
      "AutoCloseEncounter",
      "DraftAutoClosePrompt",
    ]);
    expect(all.filter((d) => lifecycleDecisionMeta(d).hardBlocked)).toEqual([
      "HardBlockedCriticalAlert",
      "AwaitingClinicianSignOff",
    ]);
  });

  it("hides control without opd.queue.view permission", () => {
    grantedPerms = new Set();
    render(<OpdLifecycleHitlButton finishing={false} onApproveFinish={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Check Auto-Finish/i })).toBeNull();
  });

  it("evaluates DraftAutoClosePrompt and triggers HITL visit completion on approval", async () => {
    evaluateOpdLifecycle.mockResolvedValueOnce({
      policy_mode: "DraftAndConfirm",
      decision: "DraftAutoClosePrompt",
    });
    const onApprove = vi.fn();
    const user = userEvent.setup();
    render(<OpdLifecycleHitlButton finishing={false} onApproveFinish={onApprove} />);

    await user.click(screen.getByRole("button", { name: /Check Auto-Finish/i }));
    await user.click(await screen.findByRole("button", { name: /Evaluate Lifecycle/i }));

    await waitFor(() =>
      expect(evaluateOpdLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({ clinician_signed_off: true, has_critical_lab_value: false }),
      ),
    );

    await user.click(await screen.findByRole("button", { name: /Approve & Finish Visit/i }));
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it("enforces statutory hard block on critical lab values without showing finish button", async () => {
    evaluateOpdLifecycle.mockResolvedValueOnce({
      policy_mode: "HandsFree",
      decision: "HardBlockedCriticalAlert",
    });
    const user = userEvent.setup();
    render(<OpdLifecycleHitlButton finishing={false} onApproveFinish={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /Check Auto-Finish/i }));
    await user.type(await screen.findByLabelText("Pending lab"), "2");
    await user.click(screen.getByRole("checkbox", { name: /Normal diagnostic results/i }));
    await user.click(screen.getByRole("checkbox", { name: /Critical lab value/i }));
    await user.click(screen.getByRole("button", { name: /Evaluate Lifecycle/i }));

    expect(await screen.findByText(/read back critical lab value/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approve & Finish Visit/i })).toBeNull();
  });

  it("shows honest danger alert when lifecycle evaluation fails", async () => {
    evaluateOpdLifecycle.mockRejectedValueOnce(new Error("policy store unavailable"));
    const user = userEvent.setup();
    render(<OpdLifecycleHitlButton finishing={false} onApproveFinish={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: /Check Auto-Finish/i }));
    await user.click(await screen.findByRole("button", { name: /Evaluate Lifecycle/i }));

    expect(await screen.findByText("Lifecycle check failed")).toBeInTheDocument();
    expect(screen.getByText("policy store unavailable")).toBeInTheDocument();
  });
});
