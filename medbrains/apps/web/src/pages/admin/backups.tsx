import { Group, Stack, Text } from "@mantine/core";
import { P } from "@medbrains/types";
import { IconCloudCheck } from "@tabler/icons-react";
import { useState } from "react";
import { useEffectOnce } from "react-use";
import {
  executeSyncAction,
  fetchDesktopSyncState,
  SyncModalBody,
} from "@/components/desktop/DesktopSyncStatusPill";
import {
  type LocalBackupEntry,
  type ReconnectSyncStatus,
  SYNC_POLL_MS,
  summarizeSyncPill,
} from "@/components/desktop/desktop-sync-status";
import { PageHeader } from "@/components/PageHeader";
import { Card, toast } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { isTauriDesktopRuntime } from "@/lib/desktop-runtime";
import { BackupStatusCard } from "@/pages/admin/settings/BackupStatusCard";

/** Embedded local offline sync & timed backup controls shown on the desktop app. */
function DesktopLocalBackupsCard() {
  const [state, setState] = useState<{
    status: ReconnectSyncStatus | null;
    backups: LocalBackupEntry[];
  }>({ status: null, backups: [] });
  const [busy, setBusy] = useState<"local" | "push" | "interval" | null>(null);

  /** Reloads live desktop sync status and local `.dump` backup logs. */
  async function refresh(): Promise<void> {
    try {
      setState(await fetchDesktopSyncState());
    } catch {
      // Non-standalone desktop builds omit local backup commands.
    }
  }

  /** Runs a manual local backup, cloud sync push, or timed backup cadence change. */
  async function handleAction(kind: "local" | "push" | "interval", mins?: number): Promise<void> {
    setBusy(kind);
    try {
      const updated = await executeSyncAction(kind, mins);
      if (updated) setState((prev) => ({ ...prev, status: updated }));
      else await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error), {
        id: "desktop-backup-error",
        title: "Backup action failed",
      });
    } finally {
      setBusy(null);
    }
  }

  useEffectOnce(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), SYNC_POLL_MS);
    return () => clearInterval(timer);
  });

  if (!state.status) return null;
  const summary = summarizeSyncPill(state.status, Math.floor(Date.now() / 1000));
  return (
    <Card withBorder>
      <Stack gap="md">
        <Group gap="xs">
          <IconCloudCheck size={16} aria-hidden />
          <Text fw={600}>This PC — Offline Sync &amp; Timed Safety Backups</Text>
        </Group>
        <SyncModalBody
          status={state.status}
          backups={state.backups}
          overdue={summary.overdue}
          busy={busy}
          onAction={(kind, mins) => void handleAction(kind, mins)}
        />
      </Stack>
    </Card>
  );
}

/** Dedicated Backups & Sync screen accessible directly from the left side panel. */
export function BackupsPage() {
  useRequirePermission(P.ADMIN.BACKUP_MANAGE);
  const isDesktop = isTauriDesktopRuntime();

  return (
    <Stack gap="md">
      <PageHeader
        title="Backups & Sync"
        subtitle="Manage local offline safety backups, cloud sync status, and hospital database backup history."
      />
      {isDesktop && <DesktopLocalBackupsCard />}
      <BackupStatusCard />
    </Stack>
  );
}
