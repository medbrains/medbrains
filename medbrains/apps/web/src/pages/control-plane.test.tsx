import {
  controlPlaneApi,
  type IntakeEvaluationResponse,
  type LeaseVerifyResponse,
  type PricingQuote,
  type SopTransitionResponse,
} from "@medbrains/api/modules/control-plane";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { ControlPlanePage } from "./control-plane";

const requirePermissionSpy = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useRequirePermission", () => ({ useRequirePermission: requirePermissionSpy }));

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

const MOCK_EVAL: IntakeEvaluationResponse = {
  blueprint: {
    facility_name: "Apollo Care",
    edition: "multi_specialty_growth",
    substrate: "bare_metal",
    bricks: ["core", "opd", "pharmacy"],
    compliance_tracks: ["controlled_drugs"],
    hardware: {
      main_servers: 2,
      ha_standby_nodes: 1,
      critical_manual_workstations: 4,
      handheld_scanners: 6,
    },
    advisories: ["Schedule dual-power UPS acceptance test."],
  },
  checklist: {
    facility_name: "Apollo Care",
    steps: [
      {
        id: "infra.tpm",
        title: "Verify TPM 2.0 attestation",
        phase: "infrastructure",
        owner: "ops",
        verification: "PCR 7 measured boot check",
        depends_on: [],
        blocking_for_go_live: true,
        status: { state: "pending" },
      },
    ],
  },
  readiness: {
    ready_for_go_live: false,
    total_steps: 1,
    completed_steps: 0,
    blocking_remaining: 1,
    next_actionable_ids: ["infra.tpm"],
  },
};

const MOCK_TRANSITION: SopTransitionResponse = {
  checklist: {
    ...MOCK_EVAL.checklist,
    steps: [
      {
        ...MOCK_EVAL.checklist.steps[0],
        status: { state: "verified", by: "ops@hospital", evidence: "TPM PCR 7 OK" },
      },
    ],
  },
  readiness: {
    ready_for_go_live: true,
    total_steps: 1,
    completed_steps: 1,
    blocking_remaining: 0,
    next_actionable_ids: [],
  },
};

const MOCK_QUOTE: PricingQuote = {
  currency_code: "USD",
  minor_unit_exponent: 2,
  billing_cycle: "annual",
  items: [
    {
      axis: "base_platform",
      code: "multi_specialty_growth",
      quantity: 1,
      unit_minor: 60000,
      amount_minor: 60000,
    },
  ],
  monthly_subtotal_minor: 5000,
  cycle_subtotal_minor: 60000,
  discount_minor: 6000,
  net_before_tax_minor: 54000,
  tax_lines: [{ label: "standard_tax", rate_bps: 1800, amount_minor: 9720 }],
  total_minor: 63720,
};

const MOCK_LEASE: LeaseVerifyResponse = {
  status: { state: "active" },
  lease_seq: 42,
  revocation_epoch: 3,
  brick_count: 5,
  verified_at_unix: 1_797_000_000,
  diagnostic_only: true,
};

describe("ControlPlanePage", () => {
  beforeEach(() => {
    held.clear();
    requirePermissionSpy.mockClear();
    vi.restoreAllMocks();
    vi.spyOn(controlPlaneApi, "getControlPlaneCapabilities").mockResolvedValue({
      api_version: "cp-1",
      lease_format_version: 2,
      hybrid_algorithms: ["Ed25519", "ML-DSA-65"],
    });
  });

  it("enforces studio permission and skips capabilities query without view access", () => {
    const capSpy = vi.spyOn(controlPlaneApi, "getControlPlaneCapabilities");
    render(<ControlPlanePage />);
    expect(requirePermissionSpy).toHaveBeenCalledWith("control_plane.studio.view");
    expect(capSpy).not.toHaveBeenCalled();
  });

  it("renders all four Control Plane studio tabs and disables intake submit without permission", () => {
    held.add("control_plane.studio.view");
    render(<ControlPlanePage />);
    expect(screen.getByRole("tab", { name: /intake & blueprint/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /go-live sops/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /pricing quote/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /pq lease verifier/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /generate blueprint/i })).toBeDisabled();
  });

  it("evaluates intake blueprint and verifies an SOP step through the modal", async () => {
    const user = userEvent.setup();
    held.add("control_plane.studio.view");
    held.add("control_plane.intake.evaluate");
    const evalSpy = vi
      .spyOn(controlPlaneApi, "evaluateControlPlaneIntake")
      .mockResolvedValue(MOCK_EVAL);
    const transSpy = vi
      .spyOn(controlPlaneApi, "transitionControlPlaneSop")
      .mockResolvedValue(MOCK_TRANSITION);

    render(<ControlPlanePage />);
    await user.type(screen.getByLabelText(/facility name/i), "Apollo Care");
    await user.click(screen.getByRole("button", { name: /generate blueprint/i }));

    await waitFor(() => expect(evalSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("multi_specialty_growth")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /go-live sops/i }));
    expect(await screen.findByText(/setting up apollo care/i)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /^verify$/i }));
    await user.type(await screen.findByLabelText(/verified by/i), "ops@hospital");
    await user.type(await screen.findByLabelText(/verification evidence/i), "TPM PCR 7 OK");
    await user.click(screen.getByRole("button", { name: /record verification/i }));

    await waitFor(() => expect(transSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/apollo care is ready for go-live/i)).toBeInTheDocument();
  }, 15_000);

  it("gates and calculates a 4-axis pricing quote", async () => {
    const user = userEvent.setup();
    held.add("control_plane.studio.view");
    held.add("control_plane.pricing.quote");
    const quoteSpy = vi
      .spyOn(controlPlaneApi, "calculateControlPlaneQuote")
      .mockResolvedValue(MOCK_QUOTE);

    render(<ControlPlanePage />);
    await user.click(screen.getByRole("tab", { name: /pricing quote/i }));
    await user.click(screen.getByRole("button", { name: /calculate quote/i }));

    await waitFor(() => expect(quoteSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("USD 637.20")).toBeInTheDocument();
  });

  it("rejects invalid JSON before API call and displays verified PQ lease badges", async () => {
    const user = userEvent.setup();
    held.add("control_plane.studio.view");
    held.add("control_plane.lease.verify");
    const leaseSpy = vi
      .spyOn(controlPlaneApi, "verifyControlPlaneLease")
      .mockResolvedValue(MOCK_LEASE);

    render(<ControlPlanePage />);
    await user.click(screen.getByRole("tab", { name: /pq lease verifier/i }));

    const leaseBox = screen.getByLabelText(/signed \.mblease json/i);
    const edBox = screen.getByLabelText(/ed25519 public key/i);
    const mlBox = screen.getByLabelText(/ml-dsa-65 public key/i);

    await user.type(leaseBox, "not-json");
    await user.type(edBox, "QUFBQUFBQUFBQUFBQUFBQQ==");
    await user.type(mlBox, "QkJCQkJCQkJCQkJCQkJCQg==");
    await user.click(screen.getByRole("button", { name: /verify hybrid signatures/i }));

    expect(await screen.findByText(/signed lease must be valid json/i)).toBeInTheDocument();
    expect(leaseSpy).not.toHaveBeenCalled();

    await user.clear(leaseBox);
    await user.click(leaseBox);
    await user.paste(
      '{"payload":{},"signatures":{"sig_alg":"ed25519+ml-dsa-65","key_ver":1,"ed25519_b64":"AA==","ml_dsa_65_b64":"BB=="}}',
    );
    await user.click(screen.getByRole("button", { name: /verify hybrid signatures/i }));

    await waitFor(() => expect(leaseSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("seq 42")).toBeInTheDocument();
    expect(screen.getByText("epoch 3")).toBeInTheDocument();
    expect(screen.getByText("5 bricks")).toBeInTheDocument();
  });
});
