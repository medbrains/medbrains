/** Unit tests for the Control Plane go-live SOP checklist panel (CP-1d.2b). */
import {
  controlPlaneApi,
  type GoLiveReadiness,
  type SopChecklist,
} from "@medbrains/api/modules/control-plane";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { SopPanel } from "./sop-panel";

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

const CHECKLIST: SopChecklist = {
  facility_name: "Apollo Care",
  steps: [
    {
      id: "infra.tpm",
      title: "Verify TPM 2.0",
      phase: "infrastructure",
      owner: "ops",
      verification: "PCR 7 check",
      depends_on: [],
      blocking_for_go_live: true,
      status: { state: "pending" },
    },
    {
      id: "reg.audit",
      title: "Audit sign-off",
      phase: "regulatory",
      owner: "compliance",
      verification: "Signed PDF",
      depends_on: ["infra.tpm"],
      blocking_for_go_live: true,
      status: { state: "blocked", reason: "Waiting on infra.tpm" },
    },
    {
      id: "id.rbac",
      title: "Seed RBAC roles",
      phase: "identity_and_access",
      owner: "admin",
      verification: "Role list",
      depends_on: [],
      blocking_for_go_live: false,
      status: { state: "verified", by: "ops@hospital", evidence: "OK" },
    },
    {
      id: "train.dry",
      title: "Dry run waiver",
      phase: "training_and_cutover",
      owner: "lead",
      verification: "Sign-off",
      depends_on: [],
      blocking_for_go_live: false,
      status: { state: "waived", by: "lead@hospital", reason: "Done off-site" },
    },
  ],
};

const READINESS: GoLiveReadiness = {
  ready_for_go_live: false,
  total_steps: 4,
  completed_steps: 2,
  blocking_remaining: 2,
  next_actionable_ids: ["infra.tpm"],
};

describe("SopPanel", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
  });

  it("prompts to evaluate intake when checklist is missing", () => {
    render(<SopPanel checklist={null} readiness={null} onUpdated={vi.fn()} />);
    expect(screen.getByText(/evaluate a hospital intake profile first/i)).toBeInTheDocument();
  });

  it("verifies and waives actionable SOP steps via modal and reports errors", async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    held.add("control_plane.intake.evaluate");
    const spy = vi
      .spyOn(controlPlaneApi, "transitionControlPlaneSop")
      .mockResolvedValueOnce({
        checklist: CHECKLIST,
        readiness: { ...READINESS, ready_for_go_live: true },
      })
      .mockRejectedValueOnce(new Error("Prerequisite incomplete"));

    render(<SopPanel checklist={CHECKLIST} readiness={READINESS} onUpdated={onUpdated} />);
    await user.click(screen.getAllByRole("button", { name: /^verify$/i })[0]);
    await user.type(await screen.findByLabelText(/verified by/i), "ops@hospital");
    await user.type(await screen.findByLabelText(/verification evidence/i), "PCR 7 OK");
    await user.click(screen.getByRole("button", { name: /record verification/i }));

    await waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
    expect(spy).toHaveBeenCalledTimes(1);

    await user.click(screen.getAllByRole("button", { name: /^waive$/i })[0]);
    await user.type(await screen.findByLabelText(/waiver approved by/i), "lead@hospital");
    await user.type(await screen.findByLabelText(/waiver rationale/i), "Deferred cutover");
    await user.click(screen.getByRole("button", { name: /record waiver/i }));
    expect(await screen.findByText(/prerequisite incomplete/i)).toBeInTheDocument();
  });
});
