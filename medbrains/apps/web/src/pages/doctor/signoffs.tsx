/**
 * Doctor sign-off queue — Stitch Enterprise Carbon workbench with KPI summary
 * strip, compact clinical-notes side-by-side strip, single-line OverflowTabBar,
 * live search & overdue filter, and quick-sign workflow.
 */
import { Group, SimpleGrid, Stack } from "@mantine/core";
import { authApi } from "@medbrains/api/modules/auth";
import { useAuthStore, useHasPermission } from "@medbrains/stores";
import { P, type PendingSignoffEntry } from "@medbrains/types";
import { IconClipboardCheck, IconKey, IconRefresh } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { CountersignCard } from "@/components/Clinical/case-sheet/CountersignCard";
import { UnsignedNotesCard } from "@/components/Clinical/case-sheet/UnsignedNotesCard";
import { SignWorkspace } from "@/components/Doctor/SignWorkspace";
import { PageHeader } from "@/components/PageHeader";
import { Alert, Button } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { useSignableTypes } from "@/hooks/useSignableTypes";
import { signoffService } from "@/services/signoff.service";
import { buildSignoffTabs, SignoffTabsWorkspace } from "./SignoffQueuePanel";
import { computeQueueStats, SignoffSummaryStrip } from "./SignoffSummaryStrip";

/** Loads sign-off queue state, permissions, passkey status, and tab descriptors. */
function useSignoffsWorkbench() {
  useRequirePermission(P.DOCTOR.SIGNOFFS.VIEW_OWN);
  const canViewRegister = useHasPermission(P.DOCTOR.SIGNOFFS.VERBAL_REGISTER);
  const currentUserId = useAuthStore((state) => state.user?.id) ?? "";
  const canSeeCriticalValues = useHasPermission(P.LAB.ORDERS_LIST) && currentUserId.length > 0;
  const { types, isError: typesFailed } = useSignableTypes();
  const queue = useQuery({
    queryKey: ["my-pending-signoffs"],
    queryFn: () => signoffService.getMyPendingSignoffs(),
    refetchInterval: 30_000,
  });
  const passkeys = useQuery({
    queryKey: ["auth-passkeys"],
    queryFn: () => authApi.listPasskeys(),
    enabled: currentUserId.length > 0,
    retry: false,
  });
  const items = queue.data ?? [];
  const stats = useMemo(() => computeQueueStats(queue.error ? [] : items), [items, queue.error]);
  const grouped = useMemo(() => (queue.error ? {} : groupByType(items)), [items, queue.error]);
  const tabs = useMemo(
    () =>
      buildSignoffTabs(
        grouped,
        items.length,
        Boolean(queue.error),
        types,
        canSeeCriticalValues,
        canViewRegister,
      ),
    [grouped, items.length, queue.error, types, canSeeCriticalValues, canViewRegister],
  );
  return {
    canViewRegister,
    canSeeCriticalValues,
    currentUserId,
    types,
    typesFailed,
    queue,
    items,
    stats,
    grouped,
    tabs,
    hasPasskey: (passkeys.data?.length ?? 0) > 0,
  };
}

/** The doctor's sign-off queue: notes and orders waiting for signature or countersignature. */
export default function SignoffsPage() {
  const wb = useSignoffsWorkbench();
  const [signTarget, setSignTarget] = useState<PendingSignoffEntry | null>(null);
  const [activeTab, setActiveTab] = useState("all");
  const [search, setSearch] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);

  return (
    <Stack gap="md">
      <PageHeader
        title="Sign-off queue"
        subtitle={wb.queue.error ? "The sign-off list didn't load" : queueSubtitle(wb.stats)}
        icon={<IconClipboardCheck size={20} stroke={1.5} />}
        color="warning"
        actions={
          <SignoffHeaderActions
            showPasskey={wb.currentUserId.length > 0}
            hasPasskey={wb.hasPasskey}
            refreshing={wb.queue.isFetching && !wb.queue.isLoading}
            onRefresh={() => void wb.queue.refetch()}
          />
        }
      />
      {wb.typesFailed && (
        <Alert tone="warning" title="Signing is unavailable">
          The list of signable records could not be loaded, so no Sign button is shown. Reload the
          page to try again.
        </Alert>
      )}
      <SignoffSummaryStrip stats={wb.stats} error={Boolean(wb.queue.error)} />
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
        <UnsignedNotesCard />
        <CountersignCard />
      </SimpleGrid>
      <SignoffTabsWorkspace
        items={wb.items}
        grouped={wb.grouped}
        tabs={wb.tabs}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        search={search}
        overdueOnly={overdueOnly}
        onSearch={setSearch}
        onToggleOverdue={() => setOverdueOnly((v) => !v)}
        types={wb.types}
        onSign={setSignTarget}
        loading={wb.queue.isLoading}
        error={wb.queue.error}
        onRetry={() => void wb.queue.refetch()}
        canSeeCriticalValues={wb.canSeeCriticalValues}
        canViewRegister={wb.canViewRegister}
        currentUserId={wb.currentUserId}
      />
      {signTarget && (
        <SignWorkspace
          opened={!!signTarget}
          target={signTarget}
          onClose={() => setSignTarget(null)}
          onSigned={() => {
            setSignTarget(null);
            void wb.queue.refetch();
          }}
        />
      )}
    </Stack>
  );
}

/** Right-aligned header actions: passkey readiness link + queue refresh button. */
function SignoffHeaderActions({
  showPasskey,
  hasPasskey,
  refreshing,
  onRefresh,
}: {
  showPasskey: boolean;
  hasPasskey: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const navigate = useNavigate();
  return (
    <Group gap="xs" wrap="nowrap">
      {showPasskey && (
        <Button
          size="xs"
          tone={hasPasskey ? "secondary" : "ghost"}
          leftSection={<IconKey size={14} />}
          onClick={() => navigate("/doctor/profile")}
        >
          {hasPasskey ? "Passkey ready" : "Set up passkey"}
        </Button>
      )}
      <Button
        size="xs"
        tone="secondary"
        loading={refreshing}
        leftSection={<IconRefresh size={14} />}
        onClick={onRefresh}
      >
        Refresh
      </Button>
    </Group>
  );
}

/** Groups pending records by record type, one tab each. */
function groupByType(items: PendingSignoffEntry[]): Record<string, PendingSignoffEntry[]> {
  const g: Record<string, PendingSignoffEntry[]> = {};
  for (const it of items) {
    const arr = g[it.record_type] ?? [];
    arr.push(it);
    g[it.record_type] = arr;
  }
  return g;
}

/** Formats the header subtitle: pending, overdue medico-legal, and overdue countersign counts. */
function queueSubtitle(stats: ReturnType<typeof computeQueueStats>): string {
  return `${stats.pending} pending • ${stats.overdueMedicoLegal} overdue medico-legal • ${stats.countersignOverdue} countersign overdue`;
}
