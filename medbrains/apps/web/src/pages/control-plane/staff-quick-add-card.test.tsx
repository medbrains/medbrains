/** Tests for inline HIS staff & role onboarding card inside Control Plane Studio (CP-2b.2b). */
import { setupApi } from "@medbrains/api/modules/setup";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import { StaffQuickAddCard } from "./staff-quick-add-card";

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

/** Grants one or more permission codes for the current test case. */
function grant(...codes: string[]) {
  for (const c of codes) held.add(c);
}

describe("StaffQuickAddCard", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
  });

  it("gates roles query and disables submit when user/role permissions are missing", () => {
    const rolesSpy = vi.spyOn(setupApi, "listRoles");
    render(<StaffQuickAddCard />);
    expect(rolesSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /add staff user/i })).toBeDisabled();
  });

  it("creates a staff user with an active role code and preserves role after reset", async () => {
    const user = userEvent.setup();
    grant("admin.users.create", "admin.roles.list");
    vi.spyOn(setupApi, "listRoles").mockResolvedValue([
      { id: "r1", code: "doctor", name: "Doctor", is_active: true } as never,
      { id: "r2", code: "retired", name: "Retired Role", is_active: false } as never,
    ]);
    const createSpy = vi.spyOn(setupApi, "createSetupUser").mockResolvedValue({
      id: "u1",
      full_name: "Dr. Priya Nair",
      username: "dr.priya",
      role: "doctor",
    } as never);

    render(<StaffQuickAddCard />);
    expect(await screen.findByText("1 active role(s)")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Full name"), "Dr. Priya Nair");
    await user.type(screen.getByLabelText("Username"), "dr.priya");
    await user.type(screen.getByLabelText("Work email"), "priya@hospital.org");
    await user.type(screen.getByLabelText("Temporary password"), "StrongPass123!");
    await user.click(screen.getByPlaceholderText(/select doctor, nurse/i));
    expect(screen.queryByText("Retired Role")).not.toBeInTheDocument();
    await user.click(await screen.findByText("Doctor"));

    await user.click(screen.getByRole("button", { name: /add staff user/i }));
    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith({
        full_name: "Dr. Priya Nair",
        username: "dr.priya",
        email: "priya@hospital.org",
        password: "StrongPass123!",
        role: "doctor",
      }),
    );
    expect(await screen.findByText(/added dr\. priya nair/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toHaveValue("");
  });

  it("surfaces empty-roles warning and backend user creation errors", async () => {
    const user = userEvent.setup();
    grant("admin.users.create", "admin.roles.list");
    const rolesSpy = vi.spyOn(setupApi, "listRoles").mockResolvedValueOnce([]);

    const { unmount } = render(<StaffQuickAddCard />);
    expect(await screen.findByText(/no active roles found/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add staff user/i })).toBeDisabled();
    unmount();

    rolesSpy.mockResolvedValueOnce([
      { id: "r1", code: "nurse", name: "Nurse", is_active: true } as never,
    ]);
    vi.spyOn(setupApi, "createSetupUser").mockRejectedValueOnce(new Error("username exists"));

    render(<StaffQuickAddCard />);
    await screen.findByText("1 active role(s)");
    await user.type(screen.getByLabelText("Full name"), "Nurse Anita");
    await user.type(screen.getByLabelText("Username"), "anita.n");
    await user.type(screen.getByLabelText("Work email"), "anita@hospital.org");
    await user.type(screen.getByLabelText("Temporary password"), "StrongPass123!");
    await user.click(screen.getByPlaceholderText(/select doctor, nurse/i));
    await user.click(await screen.findByText("Nurse"));
    await user.click(screen.getByRole("button", { name: /add staff user/i }));
    expect(await screen.findByText(/username exists/i)).toBeInTheDocument();
  });
});
