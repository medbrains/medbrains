/** Tests for 1-click live hospital readiness checks in Control Plane Go-live SOPs (CP-3). */
import { adminApi } from "@medbrains/api/modules/admin";
import { setupApi } from "@medbrains/api/modules/setup";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { LiveReadinessCard } from "./live-readiness-card";

const held = vi.hoisted(() => new Set<string>());
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medbrains/stores")>()),
  useHasPermission: (code: string) => held.has(code),
}));

describe("LiveReadinessCard", () => {
  beforeEach(() => {
    held.clear();
    vi.restoreAllMocks();
  });

  it("disables live checks when admin.settings.general.manage is absent", () => {
    render(<LiveReadinessCard />);
    expect(screen.getByRole("button", { name: /run live readiness check/i })).toBeDisabled();
  });

  it("runs all 4 live checks and displays an all-passing summary with runtime metadata", async () => {
    const user = userEvent.setup();
    held.add("admin.settings.general.manage");
    vi.spyOn(adminApi, "getInfraStatus").mockResolvedValue({
      secrets_backend: "aws-secrets-manager",
      deploy_mode: "onprem",
      startup_checks: [],
    });
    vi.spyOn(setupApi, "systemHealth").mockResolvedValue({
      users: 12,
      departments: 8,
      modules: 14,
      migrations_applied: 240,
      server_version: "3.35.8",
    });
    vi.spyOn(setupApi, "completenessCheck").mockResolvedValue({
      departments: 8,
      users: 12,
      roles: 6,
      services: 40,
      locations: 4,
      drugs: 120,
      lab_tests: 85,
    });
    vi.spyOn(adminApi, "getDomainStatus").mockRejectedValue(
      Object.assign(new Error("Set a custom domain first (Settings → Organization)"), {
        status: 400,
      }),
    );

    render(<LiveReadinessCard />);
    await user.click(screen.getByRole("button", { name: /run live readiness check/i }));

    expect(await screen.findByText("All checks passing")).toBeInTheDocument();
    expect(screen.getByText(/no custom mail domain configured/i)).toBeInTheDocument();
    expect(screen.getByText("Deploy: onprem")).toBeInTheDocument();
    expect(screen.getByText("Secrets: aws-secrets-manager")).toBeInTheDocument();
    expect(screen.getByText("Server: 3.35.8")).toBeInTheDocument();
    expect(screen.getByText(/240 migrations applied/i)).toBeInTheDocument();
  });

  it("surfaces partial endpoint failures and preflight warnings with fix actions", async () => {
    const user = userEvent.setup();
    held.add("admin.settings.general.manage");
    vi.spyOn(adminApi, "getInfraStatus").mockResolvedValue({
      secrets_backend: "env",
      deploy_mode: "saas",
      startup_checks: [
        {
          check: "jwt-key",
          level: "fail",
          detail: "Dev JWT secret active",
          fix: "Rotate JWT_SECRET in production.",
        },
      ],
    });
    vi.spyOn(setupApi, "systemHealth").mockRejectedValue(new Error("db timeout"));
    vi.spyOn(setupApi, "completenessCheck").mockResolvedValue({
      departments: 0,
      users: 0,
      roles: 0,
      services: 0,
      locations: 0,
      drugs: 0,
      lab_tests: 0,
    });
    vi.spyOn(adminApi, "getDomainStatus").mockResolvedValue({
      domain: "care.org",
      all_ok: false,
      records: [],
    });

    render(<LiveReadinessCard />);
    await user.click(screen.getByRole("button", { name: /run live readiness check/i }));

    expect(await screen.findByText("2 failing")).toBeInTheDocument();
    expect(screen.getByText("Rotate JWT_SECRET in production.")).toBeInTheDocument();
    expect(screen.getByText("db timeout")).toBeInTheDocument();
    expect(screen.getByText(/DNS records still propagating/i)).toBeInTheDocument();
  });
});
