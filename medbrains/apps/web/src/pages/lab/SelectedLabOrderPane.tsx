import { Box, Group, Stack, Text } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import type { LabOrder, LabTestCatalog } from "@medbrains/types";
import { P } from "@medbrains/types";
import { IconArrowRight, IconFlask, IconPrinter } from "@tabler/icons-react";
import type { ComponentProps } from "react";
import { StatusDot } from "@/components";
import { PatientNameCell } from "@/components/PatientNameCell";
import { Alert, Badge, type BadgeTone, Button } from "@/components/ui";
import styles from "./lab-workbench.module.scss";
import { LabOrderDetail } from "./order-detail";
import { printLabReportPacket, statusColors } from "./shared";

/** Maps a lab priority code to its semantic badge tone. */
export function labPriorityTone(priority: string): BadgeTone {
  if (priority === "stat") return "danger";
  if (priority === "urgent") return "warning";
  return "neutral";
}

/** Fallback summary card shown when caller cannot open full order detail inline. */
function LabOrderSummaryFallback({
  order,
  patient,
  test,
  canPrintReports,
  onOpenEntry,
}: {
  order: LabOrder;
  patient?: ComponentProps<typeof PatientNameCell>["identity"];
  test?: LabTestCatalog;
  canPrintReports: boolean;
  onOpenEntry: () => void;
}) {
  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <Stack gap={4}>
          <Group gap="xs" wrap="wrap">
            <Badge size="xs" tone={labPriorityTone(order.priority)}>
              {order.priority.toUpperCase()}
            </Badge>
            <StatusDot
              color={statusColors[order.status] ?? "slate"}
              label={order.status.replace(/_/g, " ")}
            />
          </Group>
          <PatientNameCell patientId={order.patient_id} identity={patient} showUhid />
          <Group gap="xs">
            <IconFlask size={16} aria-hidden />
            <Text size="sm" fw={600}>
              {test ? test.name : "Lab order"}
            </Text>
            {test?.code && (
              <Text size="xs" c="dimmed" ff="monospace">
                {test.code}
              </Text>
            )}
          </Group>
        </Stack>
        <Text size="xs" c="dimmed" ff="monospace">
          {`Ordered ${new Date(order.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`}
        </Text>
      </Group>

      {order.rejection_reason && (
        <Alert tone="warning" title="Sample rejected — re-draw needed">
          {order.rejection_reason}
        </Alert>
      )}

      <Group justify="flex-end" gap="xs" wrap="wrap">
        {canPrintReports && order.status === "verified" && (
          <Button
            tone="secondary"
            size="sm"
            leftSection={<IconPrinter size={16} />}
            onClick={() => void printLabReportPacket(order.id)}
          >
            Print Report
          </Button>
        )}
        <Button
          tone="primary"
          size="sm"
          rightSection={<IconArrowRight size={16} />}
          onClick={onOpenEntry}
        >
          Open Result Entry &amp; Verification
        </Button>
      </Group>
    </Stack>
  );
}

/**
 * Right-side Stitch inspection & action desk for the currently selected lab
 * order. Embeds the full permission-gated `LabOrderDetail` (step bar, collect,
 * start processing, inline results, verify, print) so technologists can work
 * the queue without jumping pages, with a `Full page` escape hatch.
 */
export function SelectedLabOrderPane({
  order,
  patient,
  test,
  canPrintReports,
  onOpenEntry,
}: {
  order: LabOrder;
  patient?: ComponentProps<typeof PatientNameCell>["identity"];
  test?: LabTestCatalog;
  canPrintReports: boolean;
  onOpenEntry: () => void;
}) {
  const canViewOrder = useHasPermission(P.LAB.ORDERS_VIEW);
  const canCreateOrder = useHasPermission(P.LAB.ORDERS_CREATE);
  const canCreateResult = useHasPermission(P.LAB.RESULTS_CREATE);
  const canVerify = useHasPermission(P.LAB.RESULTS_VERIFY);
  const canUpdateResults = useHasPermission(P.LAB.RESULTS_UPDATE);
  const canAmend = useHasPermission(P.LAB.RESULTS_AMEND);

  return (
    <Box className={styles.detailPane}>
      {canViewOrder ? (
        <LabOrderDetail
          key={order.id}
          orderId={order.id}
          canCreateOrder={canCreateOrder}
          canCreateResult={canCreateResult}
          canVerify={canVerify}
          canUpdateResults={canUpdateResults}
          canAmend={canAmend}
          canPrintReports={canPrintReports}
          testName={test?.name}
          testCode={test?.code}
          embedded
        />
      ) : (
        <LabOrderSummaryFallback
          order={order}
          patient={patient}
          test={test}
          canPrintReports={canPrintReports}
          onOpenEntry={onOpenEntry}
        />
      )}
    </Box>
  );
}
