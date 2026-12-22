import type { BadgeTone } from "@/components/ui";

/** Live offline/online sync & timed safety-backup status returned by the Tauri desktop app. */
export interface ReconnectSyncStatus {
  live_sync_url: string | null;
  online: boolean;
  syncing: boolean;
  pending_outbox: number;
  needs_review: number;
  last_outbox_pushed_at: number | null;
  last_backup_pushed_at: number | null;
  last_local_backup_at: number | null;
  backup_interval_mins: number;
  next_local_backup_at: number | null;
  last_error: string | null;
}

export const DEFAULT_BACKUP_INTERVAL_MINS = 60;
export const SYNC_POLL_MS = 30_000;

/** Customisable safety-backup interval presets for standalone offline clinics. */
export const BACKUP_INTERVAL_OPTIONS = [
  { value: "15", label: "Every 15 minutes (busy OPD)" },
  { value: "30", label: "Every 30 minutes (active clinic)" },
  { value: "60", label: "Every 1 hour (recommended)" },
  { value: "120", label: "Every 2 hours" },
  { value: "240", label: "Every 4 hours (twice per shift)" },
];

/** Formats a Unix epoch timestamp (seconds) into local short date + time, or "Not yet". */
export function formatEpochTime(secs: number | null): string {
  if (secs === null || secs <= 0) return "Not yet";
  return new Date(secs * 1000).toLocaleString([], {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Computes the compact label, tone, and overdue flag for the top-header Sync Status pill. */
export function summarizeSyncPill(
  status: ReconnectSyncStatus,
  nowSecs: number,
): { label: string; tone: BadgeTone; overdue: boolean } {
  const mins = Math.max(status.backup_interval_mins || DEFAULT_BACKUP_INTERVAL_MINS, 15);
  const overdue =
    status.last_local_backup_at === null || nowSecs - status.last_local_backup_at > mins * 120;
  if (status.needs_review > 0)
    return { label: `Needs review (${status.needs_review})`, tone: "danger", overdue };
  if (status.last_error) return { label: "Sync attention", tone: "danger", overdue };
  if (status.syncing) return { label: "Syncing…", tone: "info", overdue };
  if (!status.online) {
    const suffix = status.pending_outbox > 0 ? ` · ${status.pending_outbox} pending` : "";
    return { label: `Offline${suffix}`, tone: "warning", overdue };
  }
  if (status.pending_outbox > 0)
    return { label: `Online · ${status.pending_outbox} queued`, tone: "warning", overdue };
  return overdue
    ? { label: "Backup overdue", tone: "warning", overdue }
    : { label: "Synced", tone: "success", overdue };
}
