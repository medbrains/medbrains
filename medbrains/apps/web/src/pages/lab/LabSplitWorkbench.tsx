import { Box, Group, Text, UnstyledButton } from "@mantine/core";
import type { LabOrder, LabTestCatalog } from "@medbrains/types";
import { IconUrgent } from "@tabler/icons-react";
import type { ComponentProps } from "react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { StatusDot } from "@/components";
import type { Column } from "@/components/DataTable";
import { DataTable } from "@/components/DataTable";
import { PatientNameCell } from "@/components/PatientNameCell";
import { QueryError } from "@/components/QueryError";
import { Badge, Button } from "@/components/ui";
import styles from "./lab-workbench.module.scss";
import {
  filterWorkbenchOrders,
  handleLabQueueKeyDown,
  isUrgentLabOrder,
} from "./lab-workbench-helpers";
import { labPriorityTone, SelectedLabOrderPane } from "./SelectedLabOrderPane";
import { statusColors } from "./shared";

type LabPatientIdentity = NonNullable<ComponentProps<typeof PatientNameCell>["identity"]>;

interface LabSplitWorkbenchProps {
  orders: LabOrder[];
  columns: Column<LabOrder>[];
  patientsById: ReadonlyMap<string, LabPatientIdentity>;
  testsById: ReadonlyMap<string, LabTestCatalog>;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  canPrintReports: boolean;
  canCreateOrder: boolean;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

/**
 * Stitch-designed Laboratory Split Workbench (`stitch_lab_workbench.png`):
 * prioritized order queue with 1-click STAT/Urgent focus and Arrow/Enter keyboard
 * navigation on the left + selected order action desk on the right.
 */
export function LabSplitWorkbench(props: LabSplitWorkbenchProps) {
  const { orders, columns, patientsById, testsById, loading, error, onRetry } = props;
  const { canPrintReports, canCreateOrder, page, totalPages, onPageChange } = props;
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useState<"split" | "table">("split");
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const urgentCount = orders.filter(isUrgentLabOrder).length;
  const visibleOrders = filterWorkbenchOrders(orders, urgentOnly);

  const toolbar = (
    <Group justify="space-between" gap="xs" mb="sm" wrap="wrap">
      <Button
        size="xs"
        tone={urgentOnly ? "danger" : "secondary"}
        leftSection={<IconUrgent size={16} />}
        onClick={() => setUrgentOnly((v) => !v)}
      >
        {`STAT / Urgent (${urgentCount})`}
      </Button>
      <Group gap="xs">
        <Button
          size="xs"
          tone={viewMode === "split" ? "primary" : "secondary"}
          onClick={() => setViewMode("split")}
        >
          Workbench
        </Button>
        <Button
          size="xs"
          tone={viewMode === "table" ? "primary" : "secondary"}
          onClick={() => setViewMode("table")}
        >
          Table
        </Button>
        {canCreateOrder && (
          <Button size="xs" tone="primary" onClick={() => navigate("/lab/orders/new")}>
            + New Order
          </Button>
        )}
      </Group>
    </Group>
  );

  if (viewMode === "table") {
    return (
      <Box>
        {toolbar}
        <DataTable
          columns={columns}
          data={visibleOrders}
          loading={loading}
          error={error}
          onRetry={onRetry}
          page={page}
          totalPages={totalPages}
          onPageChange={onPageChange}
          rowKey={(row) => row.id}
        />
      </Box>
    );
  }

  return (
    <Box>
      {toolbar}
      <LabSplitBody
        orders={visibleOrders}
        urgentOnly={urgentOnly}
        onClearUrgent={() => setUrgentOnly(false)}
        patientsById={patientsById}
        testsById={testsById}
        loading={loading}
        error={error}
        onRetry={onRetry}
        canPrintReports={canPrintReports}
        selectedId={selectedId}
        onSelect={setSelectedId}
        page={page}
        totalPages={totalPages}
        onPageChange={onPageChange}
        onOpenEntry={(id) => navigate(`/lab/orders/${id}`)}
      />
    </Box>
  );
}

/** Renders the split queue + selected order panel (or honest loading/error/empty states). */
function LabSplitBody({
  orders,
  urgentOnly,
  onClearUrgent,
  patientsById,
  testsById,
  loading,
  error,
  onRetry,
  canPrintReports,
  selectedId,
  onSelect,
  page,
  totalPages,
  onPageChange,
  onOpenEntry,
}: {
  orders: LabOrder[];
  urgentOnly: boolean;
  onClearUrgent: () => void;
  patientsById: ReadonlyMap<string, LabPatientIdentity>;
  testsById: ReadonlyMap<string, LabTestCatalog>;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  canPrintReports: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onOpenEntry: (id: string) => void;
}) {
  if (error) return <QueryError error={error} onRetry={onRetry} />;
  if (loading)
    return (
      <Text size="sm" c="dimmed" py="lg">
        Loading lab worklist…
      </Text>
    );
  if (orders.length === 0)
    return (
      <Group justify="center" gap="sm" py="xl">
        <Text size="sm" c="dimmed">
          {urgentOnly
            ? "No STAT or urgent orders on this page."
            : "No lab orders match the current filter."}
        </Text>
        {urgentOnly && (
          <Button size="xs" tone="secondary" onClick={onClearUrgent}>
            Show all orders
          </Button>
        )}
      </Group>
    );

  const selected = orders.find((o) => o.id === selectedId) ?? orders[0];

  return (
    <Box className={styles.splitGrid}>
      <Box className={styles.queuePanel}>
        <Group justify="space-between" className={styles.queueHeader}>
          <Text size="xs" fw={700} c="dimmed" ff="monospace">
            {`Queue (${orders.length}) · ↑/↓ step · Enter open`}
          </Text>
          {totalPages > 1 && (
            <Group gap={4}>
              <Button
                size="compact-xs"
                tone="secondary"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
              >
                Prev
              </Button>
              <Text size="xs" c="dimmed" ff="monospace">{`${page}/${totalPages}`}</Text>
              <Button
                size="compact-xs"
                tone="secondary"
                disabled={page >= totalPages}
                onClick={() => onPageChange(page + 1)}
              >
                Next
              </Button>
            </Group>
          )}
        </Group>
        {orders.map((order) => (
          <LabQueueItem
            key={order.id}
            order={order}
            patient={patientsById.get(order.patient_id)}
            test={testsById.get(order.test_id)}
            selected={selected?.id === order.id}
            onSelect={() => onSelect(order.id)}
            onKeyDown={(e) =>
              handleLabQueueKeyDown(e, orders, selected?.id ?? null, onSelect, onOpenEntry)
            }
          />
        ))}
      </Box>
      {selected && (
        <SelectedLabOrderPane
          order={selected}
          patient={patientsById.get(selected.patient_id)}
          test={testsById.get(selected.test_id)}
          canPrintReports={canPrintReports}
          onOpenEntry={() => onOpenEntry(selected.id)}
        />
      )}
    </Box>
  );
}

/** One clickable and keyboard-navigable row card in the left prioritized lab worklist queue. */
function LabQueueItem({
  order,
  patient,
  test,
  selected,
  onSelect,
  onKeyDown,
}: {
  order: LabOrder;
  patient?: LabPatientIdentity;
  test?: LabTestCatalog;
  selected: boolean;
  onSelect: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  return (
    <UnstyledButton
      className={styles.queueItem}
      data-selected={selected}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      <Group justify="space-between" gap="xs" wrap="nowrap">
        <Badge size="xs" tone={labPriorityTone(order.priority)}>
          {order.priority.toUpperCase()}
        </Badge>
        <Text size="xs" c="dimmed" ff="monospace">
          {new Date(order.created_at).toLocaleDateString(undefined, { dateStyle: "short" })}
        </Text>
      </Group>
      <PatientNameCell patientId={order.patient_id} identity={patient} showUhid={false} />
      <Group justify="space-between" gap="xs" wrap="nowrap">
        <Text size="xs" c="dimmed" lineClamp={1}>
          {test ? test.name : "—"}
        </Text>
        <StatusDot
          color={statusColors[order.status] ?? "slate"}
          label={order.status.replace(/_/g, " ")}
        />
      </Group>
    </UnstyledButton>
  );
}
