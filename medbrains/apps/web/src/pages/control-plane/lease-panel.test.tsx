/** Unit tests for the Control Plane PQ hybrid `.mblease` verifier panel (CP-1d.2d). */
import { controlPlaneApi, type LeaseVerifyResponse } from "@medbrains/api/modules/control-plane";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { LeasePanel } from "./lease-panel";

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

const VALID_JSON =
  '{"payload":{},"signatures":{"sig_alg":"ed25519+ml-dsa-65","key_ver":1,"ed25519_b64":"AA==","ml_dsa_65_b64":"BB=="}}';

const MOCK_ACTIVE: LeaseVerifyResponse = {
  status: { state: "active" },
  lease_seq: 42,
  revocation_epoch: 3,
  brick_count: 5,
  verified_at_unix: 1_797_000_000,
  diagnostic_only: true,
};

describe("LeasePanel", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
  });

  it("disables verification without lease permission", () => {
    render(<LeasePanel />);
    expect(screen.getByRole("button", { name: /verify hybrid signatures/i })).toBeDisabled();
  });

  it("validates signed lease JSON before API call and displays verified badges or errors", async () => {
    const user = userEvent.setup();
    held.add("control_plane.lease.verify");
    const spy = vi
      .spyOn(controlPlaneApi, "verifyControlPlaneLease")
      .mockResolvedValueOnce(MOCK_ACTIVE)
      .mockRejectedValueOnce(new Error("Invalid ML-DSA-65 signature"));

    render(<LeasePanel />);
    const leaseBox = screen.getByLabelText(/signed \.mblease json/i);
    await user.type(leaseBox, "not-json");
    await user.type(screen.getByLabelText(/ed25519 public key/i), "QUFBQUFBQUFBQUFBQUFBQQ==");
    await user.type(screen.getByLabelText(/ml-dsa-65 public key/i), "QkJCQkJCQkJCQkJCQkJCQg==");
    await user.click(screen.getByRole("button", { name: /verify hybrid signatures/i }));

    expect(await screen.findByText(/signed lease must be valid json/i)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();

    await user.clear(leaseBox);
    await user.click(leaseBox);
    await user.paste('{"payload":{},"signatures":{"sig_alg":"ed25519"}}');
    await user.click(screen.getByRole("button", { name: /verify hybrid signatures/i }));
    expect(spy).not.toHaveBeenCalled();

    await user.clear(leaseBox);
    await user.click(leaseBox);
    await user.paste(VALID_JSON);
    const maxUnixBox = screen.getByLabelText(/max observed unix/i);
    await user.clear(maxUnixBox);
    await user.type(maxUnixBox, "1797000000");
    await user.click(screen.getByRole("button", { name: /verify hybrid signatures/i }));

    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0].watermark.max_observed_unix).toBe(1_797_000_000);
    expect(await screen.findByText("seq 42")).toBeInTheDocument();
    expect(screen.getByText("epoch 3")).toBeInTheDocument();
    expect(screen.getByText("5 bricks")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /verify hybrid signatures/i }));
    expect(await screen.findByText(/invalid ml-dsa-65 signature/i)).toBeInTheDocument();
    expect(screen.queryByText("seq 42")).not.toBeInTheDocument();
  });
});
