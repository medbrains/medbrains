import { usePermissionStore } from "@medbrains/stores";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { SecuritySettings } from "./SecuritySettings";

const getMfaPolicy = vi.fn();
const updateMfaPolicy = vi.fn();

vi.mock("@/services/tenantSettings.service", () => ({
  tenantSettingsService: {
    getMfaPolicy: () => getMfaPolicy(),
    updateMfaPolicy: (req: unknown) => updateMfaPolicy(req),
  },
}));

const POLICY_FIXTURE = {
  required_roles: ["super_admin"],
  roles: [
    {
      role: "super_admin",
      display_name: "Super Admin",
      total_users: 2,
      enrolled_users: 2,
      unenrolled_users: 0,
    },
    {
      role: "hospital_admin",
      display_name: "Hospital Admin",
      total_users: 4,
      enrolled_users: 1,
      unenrolled_users: 3,
    },
    {
      role: "pharmacist",
      display_name: "Pharmacist",
      total_users: 0,
      enrolled_users: 0,
      unenrolled_users: 0,
    },
  ],
};

describe("SecuritySettings (mandatory MFA per role, #6060)", () => {
  beforeEach(() => {
    getMfaPolicy.mockReset();
    updateMfaPolicy.mockReset();
    usePermissionStore.getState().setPermissions("nurse", []);
  });

  it("hides all controls and does not query when admin.settings.general.manage is absent", () => {
    render(<SecuritySettings />);

    expect(screen.getByText(/do not have permission/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save policy/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(getMfaPolicy).not.toHaveBeenCalled();
  });

  it("shows per-role unenrolled counts, updates warning banner, and saves selected roles", async () => {
    const user = userEvent.setup();
    usePermissionStore
      .getState()
      .setPermissions("hospital_admin", ["admin.settings.general.manage"]);
    getMfaPolicy.mockResolvedValue(POLICY_FIXTURE);
    updateMfaPolicy.mockResolvedValue({
      ...POLICY_FIXTURE,
      required_roles: ["super_admin", "hospital_admin"],
    });

    render(<SecuritySettings />);

    const hospitalAdminBox = await screen.findByRole("checkbox", { name: /Hospital Admin/i });
    expect(hospitalAdminBox).not.toBeChecked();
    expect(screen.getByText("All 2 enrolled")).toBeInTheDocument();
    expect(screen.getByText("3 of 4 not enrolled yet")).toBeInTheDocument();
    expect(screen.getByText("No active users")).toBeInTheDocument();

    const saveBtn = screen.getByRole("button", { name: /Save policy/i });
    expect(saveBtn).toBeDisabled();

    await user.click(hospitalAdminBox);
    expect(
      screen.getByText(/3 active users in the selected roles have not enrolled/i),
    ).toBeVisible();
    expect(saveBtn).toBeEnabled();

    await user.click(saveBtn);
    await waitFor(() =>
      expect(updateMfaPolicy).toHaveBeenCalledWith({
        required_roles: ["super_admin", "hospital_admin"],
      }),
    );
  });

  it("renders QueryError when the policy request fails instead of showing empty defaults", async () => {
    usePermissionStore
      .getState()
      .setPermissions("hospital_admin", ["admin.settings.general.manage"]);
    getMfaPolicy.mockRejectedValue(new Error("403 Forbidden"));

    render(<SecuritySettings />);

    expect(await screen.findByText(/Two-factor sign-in policy didn't load/i)).toBeInTheDocument();
    expect(screen.getByText(/403 Forbidden/i)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});
