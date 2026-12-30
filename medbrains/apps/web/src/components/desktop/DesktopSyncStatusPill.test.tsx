import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { DesktopSyncStatusPill } from "./DesktopSyncStatusPill";
import {
  backupKindLabel,
  formatBackupSize,
  formatEpochTime,
  type ReconnectSyncStatus,
  summarizeSyncPill,
} from "./desktop-sync-status";

type Global = {
  __TAURI_INTERNALS__?: {
    invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  };
};

const NOW = Math.floor(Date.now() / 1000);
const baseStatus = (over: Partial<ReconnectSyncStatus> = {}): ReconnectSyncStatus => ({
  live_sync_url: "https://app.medbrains.in",
  online: true,
  syncing: false,
  pending_outbox: 0,
  needs_review: 0,
  last_outbox_pushed_at: NOW - 300,
  last_backup_pushed_at: NOW - 600,
  last_local_backup_at: NOW - 600,
  backup_interval_mins: 60,
  next_local_backup_at: NOW + 3000,
  last_error: null,
  ...over,
});

afterEach(() => {
  delete (globalThis as Global).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
});

describe("DesktopSyncStatusPill", () => {
  it("renders nothing outside desktop and updates custom backup interval inside desktop", async () => {
    expect(render(<DesktopSyncStatusPill />).container.querySelector("button")).toBeNull();
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    Element.prototype.scrollIntoView = vi.fn();
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        calls.push({ cmd, args });
        if (cmd === "desktop_reconnect_sync_status") return baseStatus();
        if (cmd === "desktop_list_local_backups") {
          return [
            {
              filename: "medbrains-scheduled-1730.dump",
              size_bytes: 7_450_000,
              modified_at_secs: NOW - 600,
              kind: "scheduled",
            },
            {
              filename: "medbrains-presync-0900.dump",
              size_bytes: 2048,
              modified_at_secs: NOW - 3600,
              kind: "pre_sync",
            },
          ];
        }
        if (cmd === "desktop_set_backup_interval") return baseStatus({ backup_interval_mins: 30 });
        return null;
      },
    };
    render(<DesktopSyncStatusPill />);
    await userEvent.click(await screen.findByRole("button", { name: /Synced/i }));
    expect(await screen.findByText("Local Backup Logs (2)")).toBeTruthy();
    expect(screen.getByText("medbrains-scheduled-1730.dump")).toBeTruthy();
    expect(formatBackupSize(512)).toBe("512 B");
    expect(formatBackupSize(2048)).toBe("2.0 KB");
    expect(formatBackupSize(7_450_000)).toBe("7.1 MB");
    expect(backupKindLabel("manual")).toEqual({ label: "Manual", tone: "neutral" });
    await userEvent.click(
      await screen.findByRole("combobox", { name: "Timed local safety backup interval" }),
    );
    await userEvent.click(await screen.findByText(/Every 30 minutes/i));
    expect(calls).toContainEqual({
      cmd: "desktop_set_backup_interval",
      args: { intervalMins: 30 },
    });
  });

  it("warns when overdue, runs manual + cloud push, and handles errors safely", async () => {
    const calls: string[] = [];
    let failNext = false;
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async (cmd) => {
        calls.push(cmd);
        if (failNext && cmd === "desktop_run_local_backup") throw new Error("Disk full");
        if (cmd === "desktop_reconnect_sync_status")
          return baseStatus({ last_local_backup_at: NOW - 10_000 });
        if (cmd === "desktop_run_local_backup") return { filename: "backup-now.dump" };
        if (cmd === "desktop_sync_push_now") return baseStatus();
        return null;
      },
    };
    render(<DesktopSyncStatusPill />);
    await userEvent.click(await screen.findByRole("button", { name: /Backup overdue/i }));
    expect(await screen.findByText("Safety backup overdue")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Save Local Backup Now" }));
    await userEvent.click(screen.getByRole("button", { name: "Push Sync & Backup Now" }));
    failNext = true;
    await userEvent.click(screen.getByRole("button", { name: "Save Local Backup Now" }));
    expect(calls).toContain("desktop_run_local_backup");
    expect(calls).toContain("desktop_sync_push_now");
  });

  it("shows danger banner for needs_review/errors and formats all sync pill states", async () => {
    (globalThis as Global).__TAURI_INTERNALS__ = {
      invoke: async () =>
        baseStatus({ online: false, pending_outbox: 3, needs_review: 2, last_error: "HTTP 503" }),
    };
    render(<DesktopSyncStatusPill />);
    await userEvent.click(await screen.findByRole("button", { name: /Needs review \(2\)/i }));
    expect(await screen.findByText("HTTP 503")).toBeTruthy();
    expect(formatEpochTime(null)).toBe("Not yet");
    expect(summarizeSyncPill(baseStatus({ syncing: true }), NOW).label).toBe("Syncing…");
    expect(
      summarizeSyncPill(baseStatus({ online: false, pending_outbox: 4 }), NOW).label,
    ).toContain("4 pending");
    expect(summarizeSyncPill(baseStatus({ online: true, pending_outbox: 2 }), NOW).label).toContain(
      "2 queued",
    );
    expect(summarizeSyncPill(baseStatus({ last_error: "Timeout" }), NOW).tone).toBe("danger");
  });
});
