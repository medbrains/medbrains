import { Box, Collapse, Group, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { ClinicalJourneyContext, LabOrder } from "@medbrains/types";
import {
  IconChevronDown,
  IconChevronUp,
  IconDroplet,
  IconExternalLink,
  IconFlask,
} from "@tabler/icons-react";
import type { ComponentProps } from "react";
import { useNavigate } from "react-router";
import { PatientContextBanner } from "@/components/Patient/PatientContextBanner";
import { PatientJourneyActions } from "@/components/Patient/PatientJourneyActions";
import { PatientNameCell } from "@/components/PatientNameCell";
import { PrintDocumentMenu } from "@/components/Print/PrintDocumentMenu";
import { Badge, Button } from "@/components/ui";
import { statusColor } from "@/lib/status-colors";
import styles from "./lab-workbench.module.scss";
import { SpecimenTubeBadge } from "./SpecimenTubeBadge";
import { statusColors, toBadgeTone } from "./shared";

interface LabOrderHeaderProps {
  order: LabOrder;
  orderId: string;
  testName?: string;
  testCode?: string;
  sampleType?: string | null;
  patient?: ComponentProps<typeof PatientNameCell>["identity"];
  ageYears?: number | null;
  crossmatchCount: number;
  journeyContext: ClinicalJourneyContext | null;
  canQueueDraw: boolean;
  queueDrawPending: boolean;
  onQueueDraw: () => void;
  /** True when mounted inside the `/lab` right-hand split workbench pane. */
  embedded?: boolean;
}

/** Renders priority, workflow status, specimen, and report status badges for an order. */
function LabOrderBadges({
  order,
  sampleType,
  crossmatchCount,
}: {
  order: LabOrder;
  sampleType?: string | null;
  crossmatchCount: number;
}) {
  return (
    <Group gap="xs" wrap="wrap">
      <Badge tone={toBadgeTone(statusColor(order.priority))} size="xs">
        {order.priority.toUpperCase()}
      </Badge>
      <Badge tone={toBadgeTone(statusColors[order.status])} size="xs">
        {order.status.replace(/_/g, " ")}
      </Badge>
      <Text size="xs" c="dimmed" ff="monospace">
        {`#${order.id.slice(0, 8)}`}
      </Text>
      {sampleType && <SpecimenTubeBadge sampleType={sampleType} />}
      {order.report_status && (
        <Badge tone={order.is_report_locked ? "danger" : "primary"} size="xs">
          {order.report_status}
          {order.is_report_locked ? " (locked)" : ""}
        </Badge>
      )}
      {order.is_outsourced && (
        <Badge tone="accent" size="xs">
          Outsourced
        </Badge>
      )}
      {order.parent_order_id && (
        <Badge tone="primary" size="xs">
          Add-on
        </Badge>
      )}
      {crossmatchCount > 0 && (
        <Badge tone="danger" size="xs" leftSection={<IconDroplet size={16} />}>
          {`Crossmatch (${crossmatchCount})`}
        </Badge>
      )}
    </Group>
  );
}

/**
 * Clean Stitch Enterprise Carbon header for a lab order (used both inside the
 * `/lab` split workbench right pane and on `/lab/orders/:id`). Keeps patient
 * journey cross-links tucked behind a collapsible button so lab workflow steps
 * and result entry stay immediately visible at the top of the screen.
 */
export function LabOrderHeader({
  order,
  orderId,
  testName,
  testCode,
  sampleType,
  patient,
  ageYears,
  crossmatchCount,
  journeyContext,
  canQueueDraw,
  queueDrawPending,
  onQueueDraw,
  embedded = false,
}: LabOrderHeaderProps) {
  const navigate = useNavigate();
  const [actionsOpen, { toggle: toggleActions }] = useDisclosure(false);

  return (
    <Stack gap="sm">
      <Box className={styles.orderHeaderBox}>
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
          <Stack gap={4}>
            <LabOrderBadges
              order={order}
              sampleType={sampleType}
              crossmatchCount={crossmatchCount}
            />

            <Group gap="xs" align="center" wrap="wrap">
              <PatientNameCell patientId={order.patient_id} identity={patient} showGender />
              {ageYears != null && (
                <Text size="xs" c="dimmed" ff="monospace">
                  {`${ageYears} y`}
                </Text>
              )}
            </Group>

            {testName && (
              <Group gap={6} wrap="wrap">
                <IconFlask size={16} aria-hidden />
                <Text size="sm" fw={600}>
                  {testName}
                </Text>
                {testCode && (
                  <Text size="xs" c="dimmed" ff="monospace">
                    {testCode}
                  </Text>
                )}
              </Group>
            )}
          </Stack>

          <Group gap="xs" wrap="wrap">
            {canQueueDraw && !order.collected_at && (
              <Button
                size="xs"
                tone="secondary"
                leftSection={<IconDroplet size={16} />}
                loading={queueDrawPending}
                onClick={onQueueDraw}
              >
                Send to draw queue
              </Button>
            )}
            <PrintDocumentMenu
              idKind="lab_order"
              recordId={orderId}
              exclude={["lab-report", "lab-report-full"]}
            />
            {journeyContext && (
              <Button
                size="xs"
                tone="secondary"
                rightSection={
                  actionsOpen ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />
                }
                onClick={toggleActions}
              >
                Patient actions
              </Button>
            )}
            {embedded && (
              <Button
                size="xs"
                tone="ghost"
                rightSection={<IconExternalLink size={16} />}
                onClick={() => navigate(`/lab/orders/${orderId}`)}
              >
                Full page
              </Button>
            )}
          </Group>
        </Group>
      </Box>

      {!embedded && (
        <PatientContextBanner patientId={order.patient_id} hideLoadingState collectLane="lab" />
      )}

      {journeyContext && (
        <Collapse expanded={actionsOpen}>
          <Box className={styles.orderHeaderBox}>
            <PatientJourneyActions
              context={journeyContext}
              hiddenActionIds={["lab.open_order", "lab.record_result"]}
              size="xs"
            />
          </Box>
        </Collapse>
      )}
    </Stack>
  );
}
