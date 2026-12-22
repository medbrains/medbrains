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
  type ReconnectSyncStatus,
  SYNC_POLL_MS,
  summarizeSyncPill,
} from "./desktop-sync-status";

interface Tracker {
  lastBackupSeen: number | null;
  overdueAlerted: boolean;
  lastErrorSeen: string | null;
}

/** Emits non-spamming safety notifications when a timed backup lands, fails, or is overdue. */
function notifyBackupSafety(
  next: ReconnectSyncStatus,
  tracker: Tracker,
  onBackupNow: () => void,
  onOpen: () => void,
): void {
  const { overdue } = summarizeSyncPill(next, Math.floor(Date.now() / 1000));
  if (
    next.last_local_backup_at !== null &&
    tracker.lastBackupSeen !== null &&
    next.last_local_backup_at > tracker.lastBackupSeen
  ) {
    toast.success(`Safety backup saved at ${formatEpochTime(next.last_local_backup_at)}.`, {
      id: "desktop-backup-saved",
      title: "Timed local backup complete",
    });
  }
  tracker.lastBackupSeen = next.last_local_backup_at;
  if (next.last_error && next.last_error !== tracker.lastErrorSeen) {
    tracker.lastErrorSeen = next.last_error;
    toast.error(next.last_error, {
      id: "desktop-backup-error",
      title: "Offline sync error",
      actions: [{ label: "Details", onClick: onOpen }],
    });
  } else if (!next.last_error) tracker.lastErrorSeen = null;
  if (overdue && !tracker.overdueAlerted) {
    tracker.overdueAlerted = true;
    toast.warning("No recent local safety backup on this PC.", {
      id: "desktop-backup-overdue",
      title: "Safety backup overdue",
      actions: [{ label: "Backup now", primary: true, onClick: onBackupNow }],
    });
  } else if (!overdue) tracker.overdueAlerted = false;
}

/** Top-header Sync & Safety Backup pill shown only inside the Tauri desktop app. */
export function DesktopSyncStatusPill() {
  const isDesktop = isTauriDesktopRuntime();
  const [opened, { open, close }] = useDisclosure(false);
  const [status, setStatus] = useState<ReconnectSyncStatus | null>(null);
  const [busy, setBusy] = useState<"local" | "push" | "interval" | null>(null);
  const tracker = useRef<Tracker>({
    lastBackupSeen: null,
    overdueAlerted: false,
    lastErrorSeen: null,
  });

  /** Fetches the latest sync status from the Tauri desktop app. */
  async function refreshStatus(): Promise<void> {
    try {
      const next = await desktopInvoke<ReconnectSyncStatus>("desktop_reconnect_sync_status");
      setStatus(next);
      notifyBackupSafety(next, tracker.current, () => void runAction("local"), open);
    } catch {
      // Desktop runtime without standalone reconnect commands stays quiet.
    }
  }

  /** Executes a local backup, cloud sync push, or backup timer update with safety toasts. */
  async function runAction(kind: "local" | "push" | "interval", intervalMins?: number) {
    setBusy(kind);
    try {
      if (kind === "local") {
        const entry = await desktopInvoke<{ filename: string }>("desktop_run_local_backup");
        toast.success(`Saved ${entry.filename} on this PC.`, {
          id: "desktop-backup-saved",
          title: "Local safety backup saved",
        });
        await refreshStatus();
      } else if (kind === "push") {
        setStatus(await desktopInvoke<ReconnectSyncStatus>("desktop_sync_push_now"));
        toast.success("Offline queue and cloud safety backup are up to date.", {
          id: "desktop-sync-pushed",
          title: "Sync & cloud backup complete",
        });
      } else if (intervalMins !== undefined) {
        setStatus(
          await desktopInvoke<ReconnectSyncStatus>("desktop_set_backup_interval", { intervalMins }),
        );
        toast.info(`Timed local safety backups set to every ${intervalMins} minutes.`, {
          id: "desktop-backup-interval",
          title: "Backup timer updated",
        });
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error), {
        id: "desktop-backup-error",
        title: "Offline sync or backup failed",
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

  if (!isDesktop || !status) return null;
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
        <Stack gap="md">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Group gap="xs">
              <Badge tone={status.online ? "success" : "warning"}>
                {status.online ? "Online" : "Offline mode"}
              </Badge>
              <Badge tone={status.pending_outbox > 0 ? "warning" : "neutral"}>
                {status.pending_outbox} pending writes
              </Badge>
              {status.needs_review > 0 && (
                <Badge tone="danger">{status.needs_review} needs review</Badge>
              )}
            </Group>
            <Text size="xs" c="dimmed">
              Server: {status.live_sync_url ?? "Local-only PC"}
            </Text>
          </Group>
          {status.last_error && (
            <Alert tone="danger" title="Sync or backup error">
              {status.last_error}
            </Alert>
          )}
          {summary.overdue && !status.last_error && (
            <Alert tone="warning" title="Safety backup overdue">
              This computer has not completed a local safety backup within your scheduled window.
            </Alert>
          )}
          <Select
            label="Timed local safety backup interval"
            description="Automatic offline backups run on this schedule with in-between safety notifications."
            data={BACKUP_INTERVAL_OPTIONS}
            value={String(status.backup_interval_mins || DEFAULT_BACKUP_INTERVAL_MINS)}
            disabled={busy === "interval"}
            comboboxProps={{ withinPortal: false }}
            onChange={(val) => {
              const mins = Number(val);
              if (Number.isFinite(mins) && mins >= 15) void runAction("interval", mins);
            }}
          />
          <Group gap="lg" wrap="wrap">
            <Text size="xs" c="dimmed">
              Last local: {formatEpochTime(status.last_local_backup_at)}
            </Text>
            <Text size="xs" c="dimmed">
              Next timed: {formatEpochTime(status.next_local_backup_at)}
            </Text>
            <Text size="xs" c="dimmed">
              Last cloud: {formatEpochTime(status.last_backup_pushed_at)}
            </Text>
          </Group>
          <Group gap="sm" wrap="wrap">
            <Button
              tone="secondary"
              size="sm"
              leftSection={<IconDatabaseExport size={16} aria-hidden />}
              loading={busy === "local"}
              onClick={() => void runAction("local")}
            >
              Save Local Backup Now
            </Button>
            <Button
              tone="primary"
              size="sm"
              leftSection={<IconCloudUpload size={16} aria-hidden />}
              loading={busy === "push"}
              onClick={() => void runAction("push")}
            >
              Push Sync & Backup Now
            </Button>
          </Group>
          <Text size="xs" c="dimmed">
            Cloud backup logs appear under Admin &rarr; System Health &rarr; Database Backups.
          </Text>
        </Stack>
      </Modal>
    </>
  );
}
