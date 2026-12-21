import { Box, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import type {
  BillingSummaryResponse,
  InvestigationsResponse,
  MarListRow,
  NursingTask,
} from "@medbrains/types";
import { P } from "@medbrains/types";
import { IconChecklist, IconFlask, IconPill, IconReceipt } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui";
import { ipdService } from "@/services/ipd.service";

type BadgeTone = "primary" | "success" | "warning" | "danger" | "neutral";

/** Summarizes due, overdue, and high-alert counts from an admission's MAR rows. */
export function summarizeMarSnapshot(rows: readonly MarListRow[], nowMs = Date.now()) {
  let due = 0;
  let overdue = 0;
  let highAlert = 0;
  for (const m of rows) {
    if (m.is_high_alert && m.status === "scheduled") highAlert += 1;
    if (m.status === "missed") overdue += 1;
    else if (m.status === "scheduled") {
      if (new Date(m.scheduled_at).getTime() < nowMs) overdue += 1;
      else due += 1;
    }
  }
  return { total: rows.length, due, overdue, highAlert };
}

/** One compact Carbon KPI tile inside the IPD inpatient rounds snapshot strip. */
function SnapshotCard({
  icon,
  title,
  metric,
  detail,
  badge,
  tone = "neutral",
}: {
  icon: React.ReactNode;
  title: string;
  metric: string;
  detail: string;
  badge?: string;
  tone?: BadgeTone;
}) {
  return (
    <Box
      p="sm"
      style={{
        border: "1px solid var(--mb-border)",
        borderRadius: "var(--mantine-radius-xs)",
        background: "var(--mb-card-bg)",
      }}
    >
      <Stack gap={4}>
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Group gap={6} wrap="nowrap">
            {icon}
            <Text size="xs" c="dimmed" fw={600}>
              {title}
            </Text>
          </Group>
          {badge && (
            <Badge size="xs" tone={tone}>
              {badge}
            </Badge>
          )}
        </Group>
        <Text size="md" fw={700} ff="monospace">
          {metric}
        </Text>
        <Text size="xs" c="dimmed" lineClamp={1}>
          {detail}
        </Text>
      </Stack>
    </Box>
  );
}

/** Renders the MAR due/overdue/high-alert tile with honest error state. */
function MarTile({ rows, isError }: { rows?: readonly MarListRow[]; isError: boolean }) {
  if (isError) {
    return (
      <SnapshotCard
        icon={<IconPill size={16} aria-hidden />}
        title="MAR Schedule"
        metric="Unavailable"
        detail="MAR could not be loaded — open MAR tab to retry"
        badge="Error"
        tone="danger"
      />
    );
  }
  const mar = summarizeMarSnapshot(rows ?? []);
  const detail =
    mar.highAlert > 0
      ? `${mar.highAlert} high-alert dose(s) pending`
      : `${mar.total} scheduled records`;
  return (
    <SnapshotCard
      icon={<IconPill size={16} aria-hidden />}
      title="MAR Schedule"
      metric={`${mar.overdue} overdue · ${mar.due} due`}
      detail={detail}
      badge={mar.overdue > 0 ? "Overdue" : "On track"}
      tone={mar.overdue > 0 ? "danger" : "success"}
    />
  );
}

/** Renders the inpatient investigations (lab + radiology) tile with honest error state. */
function InvestigationsTile({
  data,
  isError,
}: {
  data?: InvestigationsResponse;
  isError: boolean;
}) {
  const labCount = data?.lab_orders?.length ?? 0;
  const radCount = data?.radiology_orders?.length ?? 0;
  return (
    <SnapshotCard
      icon={<IconFlask size={16} aria-hidden />}
      title="Investigations"
      metric={isError ? "Unavailable" : `${labCount + radCount} orders`}
      detail={isError ? "Could not load investigations" : `${labCount} lab · ${radCount} radiology`}
      badge={isError ? "Error" : "Active"}
      tone={isError ? "danger" : "primary"}
    />
  );
}

/** Renders the inpatient running-bill vs payments tile with honest error state. */
function BillingTile({ data, isError }: { data?: BillingSummaryResponse; isError: boolean }) {
  if (isError) {
    return (
      <SnapshotCard
        icon={<IconReceipt size={16} aria-hidden />}
        title="Running Bill"
        metric="Unavailable"
        detail="Billing summary unavailable"
        badge="Error"
        tone="danger"
      />
    );
  }
  const hasDue = Boolean(data && data.outstanding_balance > 0);
  return (
    <SnapshotCard
      icon={<IconReceipt size={16} aria-hidden />}
      title="Running Bill"
      metric={data ? `${data.total_charges}` : "—"}
      detail={
        data ? `Paid ${data.total_payments} · Bal ${data.outstanding_balance}` : "Loading charges…"
      }
      badge={hasDue ? "Balance due" : "Covered"}
      tone={hasDue ? "warning" : "success"}
    />
  );
}

/**
 * Epic-style Inpatient Rounds Snapshot shown at the top of the default IPD Overview tab:
 * consolidates pending nursing tasks, MAR due/overdue status, investigations count,
 * and running bill vs deposits without forcing clinicians to click across 26 tabs.
 */
export function IpdRoundsSnapshot({
  admissionId,
  tasks,
}: {
  admissionId: string;
  tasks: NursingTask[];
}) {
  const canViewMar = useHasPermission(P.IPD.MAR_LIST);
  const canViewBilling = useHasPermission(P.BILLING.INVOICES_LIST);
  const marQuery = useQuery<MarListRow[]>({
    queryKey: ["ipd-mar", admissionId],
    queryFn: () => ipdService.listMar(admissionId),
    enabled: canViewMar,
  });
  const invQuery = useQuery<InvestigationsResponse>({
    queryKey: ["ipd-investigations", admissionId],
    queryFn: () => ipdService.getAdmissionInvestigations(admissionId),
  });
  const billQuery = useQuery<BillingSummaryResponse>({
    queryKey: ["ipd-billing-summary", admissionId],
    queryFn: () => ipdService.getAdmissionBillingSummary(admissionId),
    enabled: canViewBilling,
  });

  const pendingTasks = tasks.filter((t) => !t.is_completed).length;
  const doneTasks = tasks.length - pendingTasks;

  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
      <SnapshotCard
        icon={<IconChecklist size={16} aria-hidden />}
        title="Nursing Tasks"
        metric={`${pendingTasks} pending`}
        detail={`${doneTasks} completed of ${tasks.length} total`}
        badge={pendingTasks > 0 ? "Action" : "Clear"}
        tone={pendingTasks > 0 ? "warning" : "success"}
      />
      {canViewMar && <MarTile rows={marQuery.data} isError={marQuery.isError} />}
      <InvestigationsTile data={invQuery.data} isError={invQuery.isError} />
      {canViewBilling && <BillingTile data={billQuery.data} isError={billQuery.isError} />}
    </SimpleGrid>
  );
}
