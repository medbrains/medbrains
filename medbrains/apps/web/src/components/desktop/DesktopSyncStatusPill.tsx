import { Group, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  IconAlertTriangle,
  IconCloudCheck,
  IconCloudOff,
  IconCloudUpload,
  IconDatabaseExport,
} from "@tabler/icons-react";
import { useRef, useState } from "react";
import { useEffectOnce } from "react-use";
import { Alert, Badge, Button, Modal, Select, toast } from "@/components/ui";
import { desktopInvoke, isTauriDesktopRuntime } from "@/lib/desktop-runtime";
import {
  BACKUP_INTERVAL_OPTIONS,
  DEFAULT_BACKUP_INTERVAL_MINS,
  formatEpochTime,
  type LocalBackupEntry,
  type ReconnectSyncStatus,
  SYNC_POLL_MS,
  summarizeSyncPill,
} from "./desktop-sync-status";
import { LocalBackupsTable } from "./LocalBackupsTable";

interface Tracker {
  lastBackupSeen: number | null;
  overdueAlerted: boolean;
  lastErrorSeen: string | null;
}

/** Emits non-spamming safety notifications when a timed backup lands, fails, or is overdue. */
function notifyBackupSafety(
  next: ReconnectSyncStatus,
  t: Tracker,
  onBackup: () => void,
  onOpen: () => void,
): void {
  const { overdue } = summarizeSyncPill(next, Math.floor(Date.now() / 1000));
  if (next.last_local_backup_at && t.lastBackupSeen && next.last_local_backup_at > t.lastBackupSeen)
    toast.success(`Saved at ${formatEpochTime(next.last_local_backup_at)}.`, {
      id: "desktop-backup-saved",
      title: "Timed backup complete",
    });
  t.lastBackupSeen = next.last_local_backup_at;
  if (next.last_error && next.last_error !== t.lastErrorSeen) {
    t.lastErrorSeen = next.last_error;
    toast.error(next.last_error, {
      id: "desktop-backup-error",
      title: "Offline sync error",
      actions: [{ label: "Details", onClick: onOpen }],
    });
  } else if (!next.last_error) t.lastErrorSeen = null;
  if (overdue && !t.overdueAlerted) {
    t.overdueAlerted = true;
    toast.warning("No recent local safety backup on this PC.", {
      id: "desktop-backup-overdue",
      title: "Safety backup overdue",
      actions: [{ label: "Backup now", primary: true, onClick: onBackup }],
    });
  } else if (!overdue) t.overdueAlerted = false;
}

/** Renders the sync summary, custom backup timer selector, and manual actions inside the modal. */
export function SyncModalBody(props: {
  status: ReconnectSyncStatus;
  backups: LocalBackupEntry[];
  overdue: boolean;
  busy: "local" | "push" | "interval" | null;
  onAction: (kind: "local" | "push" | "interval", intervalMins?: number) => void;
}) {
  const { status, backups, overdue, busy, onAction } = props;
  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Group gap="xs">
          <Badge tone={status.online ? "success" : "warning"}>
            {status.online ? "Online" : "Offline"}
          </Badge>
          <Badge tone={status.pending_outbox > 0 ? "warning" : "neutral"}>
            {status.pending_outbox} pending
          </Badge>
          {status.needs_review > 0 && <Badge tone="danger">{status.needs_review} review</Badge>}
        </Group>
        <Text size="xs" c="dimmed">
          {status.live_sync_url ?? "Local-only PC"}
        </Text>
      </Group>
      {status.last_error && (
        <Alert tone="danger" title="Sync error">
          {status.last_error}
        </Alert>
      )}
      {overdue && !status.last_error && (
        <Alert tone="warning" title="Safety backup overdue">
          No local safety backup has completed within your scheduled window.
        </Alert>
      )}
      <Select
        label="Timed local safety backup interval"
        description="Automatic offline backups run on this schedule with safety notifications."
        data={BACKUP_INTERVAL_OPTIONS}
        value={String(status.backup_interval_mins || DEFAULT_BACKUP_INTERVAL_MINS)}
        disabled={busy === "interval"}
        comboboxProps={{ withinPortal: false }}
        onChange={(v) => {
          const mins = Number(v);
          if (mins >= 15) onAction("interval", mins);
        }}
      />
      <Text size="xs" c="dimmed">
        Local: {formatEpochTime(status.last_local_backup_at)} &middot; Next:{" "}
        {formatEpochTime(status.next_local_backup_at)} &middot; Cloud:{" "}
        {formatEpochTime(status.last_backup_pushed_at)}
      </Text>
      <Group gap="sm" wrap="wrap">
        <Button
          tone="secondary"
          size="sm"
          leftSection={<IconDatabaseExport size={16} aria-hidden />}
          loading={busy === "local"}
          onClick={() => onAction("local")}
        >
          Save Local Backup Now
        </Button>
        <Button
          tone="primary"
          size="sm"
          leftSection={<IconCloudUpload size={16} aria-hidden />}
          loading={busy === "push"}
          onClick={() => onAction("push")}
        >
          Push Sync & Backup Now
        </Button>
      </Group>
      <LocalBackupsTable backups={backups} />
    </Stack>
  );
}

/** Loads sync status and local backup files from Tauri IPC in one round trip. */
export async function fetchDesktopSyncState(): Promise<{
  status: ReconnectSyncStatus;
  backups: LocalBackupEntry[];
}> {
  const [status, list] = await Promise.all([
    desktopInvoke<ReconnectSyncStatus>("desktop_reconnect_sync_status"),
    desktopInvoke<LocalBackupEntry[]>("desktop_list_local_backups").catch(() => []),
  ]);
  return { status, backups: Array.isArray(list) ? list : [] };
}

/** Executes a desktop backup/sync IPC command and shows its safety toast. */
export async function executeSyncAction(
  kind: "local" | "push" | "interval",
  intervalMins?: number,
): Promise<ReconnectSyncStatus | null> {
  if (kind === "local") {
    const entry = await desktopInvoke<{ filename: string }>("desktop_run_local_backup");
    toast.success(`Saved ${entry.filename}.`, {
      id: "desktop-backup-saved",
      title: "Local backup saved",
    });
    return null;
  }
  if (kind === "push") {
    const next = await desktopInvoke<ReconnectSyncStatus>("desktop_sync_push_now");
    toast.success("Offline queue and cloud backup synced.", {
      id: "desktop-sync-pushed",
      title: "Sync complete",
    });
    return next;
  }
  if (intervalMins !== undefined) {
    const next = await desktopInvoke<ReconnectSyncStatus>("desktop_set_backup_interval", {
      intervalMins,
    });
    toast.info(`Every ${intervalMins} min.`, {
      id: "desktop-backup-interval",
      title: "Backup timer updated",
    });
    return next;
  }
  return null;
}

/** Top-header Sync & Safety Backup pill shown only inside the Tauri desktop app. */
export function DesktopSyncStatusPill() {
  const isDesktop = isTauriDesktopRuntime();
  const [opened, { open, close }] = useDisclosure(false);
  const [state, setState] = useState<{
    status: ReconnectSyncStatus | null;
    backups: LocalBackupEntry[];
  }>({ status: null, backups: [] });
  const [busy, setBusy] = useState<"local" | "push" | "interval" | null>(null);
  const tracker = useRef<Tracker>({
    lastBackupSeen: null,
    overdueAlerted: false,
    lastErrorSeen: null,
  });

  /** Fetches the latest sync status and local backup logs from the Tauri desktop app. */
  async function refreshStatus(): Promise<void> {
    try {
      const next = await fetchDesktopSyncState();
      setState(next);
      notifyBackupSafety(next.status, tracker.current, () => void runAction("local"), open);
    } catch {
      // Desktop runtime without standalone reconnect commands stays quiet.
    }
  }

  /** Executes a local backup, cloud sync push, or backup timer update with safety toasts. */
  async function runAction(kind: "local" | "push" | "interval", intervalMins?: number) {
    setBusy(kind);
    try {
      const updated = await executeSyncAction(kind, intervalMins);
      if (updated) setState((prev) => ({ ...prev, status: updated }));
      else await refreshStatus();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error), {
        id: "desktop-backup-error",
        title: "Sync failed",
      });
    } finally {
      setBusy(null);
    }
  }

  useEffectOnce(() => {
    if (!isDesktop) return;
    void refreshStatus();
    const timer = setInterval(() => void refreshStatus(), SYNC_POLL_MS);
    return () => clearInterval(timer);
  });

  if (!isDesktop || !state.status) return null;
  const { status, backups } = state;
  const summary = summarizeSyncPill(status, Math.floor(Date.now() / 1000));
  const PillIcon =
    summary.tone === "danger" ? IconAlertTriangle : status.online ? IconCloudCheck : IconCloudOff;
  return (
    <>
      <Button
        tone="ghost"
        size="xs"
        onClick={open}
        aria-label={`Desktop sync status: ${summary.label}`}
        leftSection={<PillIcon size={16} aria-hidden />}
      >
        <Badge tone={summary.tone}>{summary.label}</Badge>
      </Button>
      <Modal opened={opened} onClose={close} size="lg" title="Offline Sync & Safety Backups">
        <SyncModalBody
          status={status}
          backups={backups}
          overdue={summary.overdue}
          busy={busy}
          onAction={(k, m) => void runAction(k, m)}
        />
      </Modal>
    </>
  );
}
