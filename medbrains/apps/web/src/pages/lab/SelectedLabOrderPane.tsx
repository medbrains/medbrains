import { Box, Group, Stack, Text } from "@mantine/core";
import type { LabOrder, LabTestCatalog } from "@medbrains/types";
import { IconArrowRight, IconFlask, IconPrinter } from "@tabler/icons-react";
import type { ComponentProps } from "react";
import { StatusDot } from "@/components";
import { PatientNameCell } from "@/components/PatientNameCell";
import { Alert, Badge, type BadgeTone, Button } from "@/components/ui";
import styles from "./lab-workbench.module.scss";
import { printLabReportPacket, statusColors } from "./shared";

/** Maps a lab priority code to its semantic badge tone. */
export function labPriorityTone(priority: string): BadgeTone {
  if (priority === "stat") return "danger";
  if (priority === "urgent") return "warning";
  return "neutral";
}

/** Right-side Stitch inspection pane for the currently selected lab order. */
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
  return (
    <Box className={styles.detailPane}>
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
              {order.report_status && (
                <Badge size="xs" tone={order.is_report_locked ? "danger" : "primary"}>
                  {order.report_status}
                  {order.is_report_locked ? " (locked)" : ""}
                </Badge>
              )}
            </Group>
            <PatientNameCell patientId={order.patient_id} identity={patient} showUhid />
            <Group gap="xs">
              <IconFlask size={15} aria-hidden />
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
            {`Ordered ${new Date(order.created_at).toLocaleString()}`}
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
              leftSection={<IconPrinter size={15} />}
              onClick={() => void printLabReportPacket(order.id)}
            >
              Print Report
            </Button>
          )}
          <Button
            tone="primary"
            size="sm"
            rightSection={<IconArrowRight size={15} />}
            onClick={onOpenEntry}
          >
            Open Result Entry &amp; Verification
          </Button>
        </Group>
      </Stack>
    </Box>
  );
}
