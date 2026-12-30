/** Tests for DeploymentCostPage live official provider calculator CTA banner (CP-2a). */
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { DeploymentCostPage } from "./deployment";

const held = vi.hoisted(() => new Set<string>());
const navigateMock = vi.hoisted(() => vi.fn());

vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useNavigate: () => navigateMock,
}));

describe("DeploymentCostPage", () => {
  beforeEach(() => {
    held.clear();
    navigateMock.mockReset();
  });

  it("hides live Control Plane calculator button when control_plane.studio.view is absent", () => {
    held.add("admin.settings.general.manage");
    render(<DeploymentCostPage />);
    expect(screen.getByText(/mid-2026 baselines/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /open live provider calculator/i }),
    ).not.toBeInTheDocument();
  });

  it("navigates to /control-plane when studio view permission is held", async () => {
    const user = userEvent.setup();
    held.add("admin.settings.general.manage");
    held.add("control_plane.studio.view");
    render(<DeploymentCostPage />);
    await user.click(screen.getByRole("button", { name: /open live provider calculator/i }));
    expect(navigateMock).toHaveBeenCalledWith("/control-plane");
  });
});
