import { Box, Group, Stack, Text, Tooltip } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type { LabOrder } from "@medbrains/types";
import { IconCheck, IconLock, IconPrinter } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { DocumentActions } from "@/components";
import { Alert, Button } from "@/components/ui";
import { confirmDestructive } from "@/lib/confirm";
import styles from "./lab-workbench.module.scss";
import { SampleRejectionModal } from "./SampleRejectionModal";
import { printLabReportPacket } from "./shared";

const STEPS = [
  { key: "ordered", num: "1", label: "Ordered" },
  { key: "sample_collected", num: "2", label: "Collected" },
  { key: "processing", num: "3", label: "Processing & Results" },
  { key: "verified", num: "4", label: "Verified & Released" },
] as const;

/** Maps an order status to the current step index (0-3, or -1 if cancelled/rejected). */
function activeStepIndex(status: string): number {
  if (status === "ordered") return 0;
  if (status === "sample_collected") return 1;
  if (status === "processing") return 2;
  if (status === "completed" || status === "verified") return 3;
  return -1;
}

/** Short clinician-friendly next-step hint for the current order stage. */
function nextStepHint(status: string, resultCount: number): string {
  if (status === "ordered") return "Next: verify wristband & scan tube barcode to collect sample.";
  if (status === "sample_collected") return "Next: start bench processing or record results below.";
  if (status === "processing") {
    return resultCount > 0
      ? `${resultCount} parameter${resultCount === 1 ? "" : "s"} recorded — ready to mark complete.`
      : "Next: enter result parameters below, then mark complete.";
  }
  if (status === "completed") return "Next: pathologist review and verification before release.";
  if (status === "verified") return "Verified and released. Ready to print or dispatch report.";
  return "Order is closed.";
}

interface LabOrderStepBarProps {
  order: LabOrder;
  resultCount: number;
  canCollect: boolean;
  canCreateResult: boolean;
  canCancel: boolean;
  canVerify: boolean;
  canUpdateResults: boolean;
  canPrintReports: boolean;
  rejectionReason: string;
  onRejectionReasonChange: (value: string) => void;
  onOpenCollect: () => void;
  onStartProcessing: () => void;
  processPending: boolean;
  onComplete: () => void;
  completePending: boolean;
  onCancel: () => void;
  onReject: (reason: string) => void;
  rejectPending: boolean;
  onVerify: () => void;
  verifyPending: boolean;
  onSetReportStatus: (status: "preliminary" | "final") => void;
  onLockReport: () => void;
}

/** Renders the 4-stage horizontal Carbon step progress indicator. */
function StepProgressRail({ status }: { status: string }) {
  const current = activeStepIndex(status);
  return (
    <Box className={styles.stepRail}>
      {STEPS.map((step, idx) => {
        const isDone = status === "verified" ? true : current > idx;
        const isActive = status !== "verified" && current === idx;
        const state = isDone ? "done" : isActive ? "active" : "idle";
        return (
          <Box key={step.key} className={styles.stepCell} data-state={state}>
            <Box className={styles.stepNum} data-state={state}>
              {isDone ? <IconCheck size={12} stroke={2.5} aria-hidden /> : step.num}
            </Box>
            <Text
              size="xs"
              fw={isActive || isDone ? 600 : 500}
              c={state === "idle" ? "dimmed" : undefined}
            >
              {step.label}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}

/** Renders the primary stage CTA button matching the order status and caller permissions. */
function PrimaryStageAction(props: LabOrderStepBarProps) {
  const { t } = useTranslation("lab");
  const { order, resultCount, canCollect, canCreateResult, canVerify, canPrintReports } = props;
  if (order.status === "ordered" && canCollect) {
    return (
      <Button tone="primary" size="xs" onClick={props.onOpenCollect}>
        {t("collectSample")}
      </Button>
    );
  }
  if (order.status === "sample_collected" && canCreateResult) {
    return (
      <Button
        tone="primary"
        size="xs"
        loading={props.processPending}
        onClick={props.onStartProcessing}
      >
        {t("startProcessing")}
      </Button>
    );
  }
  if (order.status === "processing" && canCreateResult) {
    return (
      <Tooltip label="Add the results first" disabled={resultCount > 0}>
        <Button
          tone="primary"
          size="xs"
          disabled={resultCount === 0}
          loading={props.completePending}
          onClick={props.onComplete}
        >
          {t("complete")}
        </Button>
      </Tooltip>
    );
  }
  if (order.status === "completed" && canVerify) {
    return (
      <Button tone="primary" size="xs" loading={props.verifyPending} onClick={props.onVerify}>
        {t("verifyResults")}
      </Button>
    );
  }
  if (order.status === "verified" && canPrintReports) {
    return (
      <Group gap="xs" wrap="wrap">
        <Button
          tone="primary"
          size="xs"
          leftSection={<IconPrinter size={14} />}
          onClick={() => void printLabReportPacket(order.id)}
        >
          Print report
        </Button>
        <DocumentActions templateCode="lab_report" sourceId={order.id} />
      </Group>
    );
  }
  return null;
}

/**
 * Stitch Enterprise Carbon 4-step Lab Order Progress & Next-Step Action Bar.
 * Shows exactly where the specimen sits in the lab workflow and surfaces the
 * right permission-gated next action without cluttering the screen.
 */
export function LabOrderStepBar(props: LabOrderStepBarProps) {
  const { t } = useTranslation("lab");
  const [rejectOpen, { open: openReject, close: closeReject }] = useDisclosure(false);
  const { order, resultCount, canCreateResult, canCancel, canUpdateResults } = props;
  const canReject =
    (order.status === "ordered" || order.status === "sample_collected") && canCreateResult;
  const showReportControls =
    canUpdateResults &&
    (order.status === "completed" || order.status === "verified") &&
    !order.is_report_locked;

  return (
    <Stack gap="xs">
      {order.rejection_reason && (
        <Alert tone="danger" title="Sample rejected — re-draw required">
          {order.rejection_reason}
        </Alert>
      )}

      <Box className={styles.stepCard}>
        <StepProgressRail status={order.status} />

        <Box className={styles.actionBar}>
          <Group justify="space-between" align="center" wrap="wrap" gap="sm">
            <Stack gap={2}>
              <Text size="xs" fw={600} c="dimmed" tt="uppercase" ff="monospace">
                Next step
              </Text>
              <Text size="xs" c="dimmed">
                {nextStepHint(order.status, resultCount)}
              </Text>
            </Stack>

            <Group gap="xs" wrap="wrap">
              <PrimaryStageAction {...props} />

              {canReject && (
                <Button tone="secondary" size="xs" onClick={openReject}>
                  Reject sample
                </Button>
              )}

              {order.status === "ordered" && canCancel && (
                <Button
                  tone="subtle-danger"
                  size="xs"
                  onClick={() =>
                    confirmDestructive({
                      title: "Cancel order",
                      message: "Cancel this lab order? This cannot be undone.",
                      confirmLabel: "Cancel order",
                      cancelLabel: "Keep",
                      onConfirm: props.onCancel,
                    })
                  }
                >
                  {t("cancel")}
                </Button>
              )}
            </Group>
          </Group>

          {canReject && (
            <SampleRejectionModal
              opened={rejectOpen}
              initialReason={props.rejectionReason}
              pending={props.rejectPending}
              onClose={closeReject}
              onConfirm={(formattedReason) => {
                props.onRejectionReasonChange(formattedReason);
                props.onReject(formattedReason);
                closeReject();
              }}
            />
          )}
        </Box>

        {showReportControls && (
          <Group gap="xs" wrap="wrap" className={styles.reportControlRow}>
            <Text size="xs" c="dimmed" fw={600} mr="auto">
              Report sign-off status
            </Text>
            <Button
              tone="secondary"
              size="xs"
              onClick={() => props.onSetReportStatus("preliminary")}
            >
              {t("setPreliminary")}
            </Button>
            <Button tone="secondary" size="xs" onClick={() => props.onSetReportStatus("final")}>
              {t("setFinal")}
            </Button>
            <Button
              tone="subtle-danger"
              size="xs"
              leftSection={<IconLock size={14} />}
              onClick={props.onLockReport}
            >
              {t("lockReport")}
            </Button>
          </Group>
        )}
      </Box>
    </Stack>
  );
}
