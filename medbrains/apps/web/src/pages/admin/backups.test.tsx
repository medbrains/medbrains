import { waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { BackupsPage } from "./backups";

const { invokeMock, isDesktopMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  isDesktopMock: vi.fn(() => false),
}));

vi.mock("@/hooks/useRequirePermission", () => ({
  useRequirePermission: vi.fn(),
}));

vi.mock("@medbrains/stores", async (orig) => {
  const actual = await orig<typeof import("@medbrains/stores")>();
  return {
    ...actual,
    useHasPermission: () => true,
  };
});

vi.mock("@/lib/desktop-runtime", () => ({
  isTauriDesktopRuntime: () => isDesktopMock(),
  desktopInvoke: (cmd: string, args?: Record<string, unknown>) => invokeMock(cmd, args),
}));

vi.mock("@/pages/admin/settings/BackupStatusCard", () => ({
  BackupStatusCard: () => <section>Cloud backup status card</section>,
}));

const NOW = Math.floor(Date.now() / 1000);
const SAMPLE_STATUS = {
  live_sync_url: "https://app.medbrains.in",
  online: true,
  syncing: false,
  pending_outbox: 0,
  needs_review: 0,
  last_outbox_pushed_at: NOW - 120,
  last_backup_pushed_at: NOW - 300,
  last_local_backup_at: NOW - 180,
  backup_interval_mins: 60,
  next_local_backup_at: NOW + 3420,
  last_error: null,
};

describe("BackupsPage", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    isDesktopMock.mockReturnValue(false);
  });

  it("renders cloud backup status in browser mode without desktop card", () => {
    render(<BackupsPage />);
    expect(screen.getByText("Backups & Sync")).toBeInTheDocument();
    expect(screen.getByText("Cloud backup status card")).toBeInTheDocument();
    expect(screen.queryByText(/Offline Sync & Timed Safety Backups/)).not.toBeInTheDocument();
  });

  it("renders desktop local backups card and runs manual backup in desktop mode", async () => {
    isDesktopMock.mockReturnValue(true);
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "desktop_reconnect_sync_status") return SAMPLE_STATUS;
      if (cmd === "desktop_list_local_backups") {
        return [
          {
            filename: "medbrains-scheduled-1700.dump",
            size_bytes: 2_097_152,
            modified_at_secs: NOW - 180,
            kind: "scheduled",
          },
        ];
      }
      if (cmd === "desktop_run_local_backup") {
        return { filename: "medbrains-manual-1701.dump" };
      }
      return SAMPLE_STATUS;
    });

    const user = userEvent.setup();
    render(<BackupsPage />);

    expect(await screen.findByText(/Offline Sync & Timed Safety Backups/)).toBeInTheDocument();
    expect(await screen.findByText("medbrains-scheduled-1700.dump")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Save Local Backup Now/i }));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("desktop_run_local_backup", undefined),
    );
  });
});
