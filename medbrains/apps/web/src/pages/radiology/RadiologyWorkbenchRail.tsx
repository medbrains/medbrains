import { Box, Group, Text, UnstyledButton } from "@mantine/core";
import type { RadiologyOrder } from "@medbrains/types";
import { IconChevronRight } from "@tabler/icons-react";
import { useMemo } from "react";
import { Badge, Button } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";

const PRIORITY_CHIPS = [
  { value: null, label: "All" },
  { value: "stat", label: "STAT" },
  { value: "urgent", label: "Urgent" },
  { value: "routine", label: "Routine" },
] as const;

const REPORTING_STAGES = [
  { num: 1, value: "ordered", label: "Ordered" },
  { num: 2, value: "in_progress", label: "Acquired / Scanning" },
  { num: 3, value: "completed", label: "Dictate & Report" },
  { num: 4, value: "verified", label: "Signed & Sent" },
] as const;

const STAGE_ALIAS: Record<string, string> = {
  ordered: "ordered",
  scheduled: "ordered",
  in_progress: "in_progress",
  completed: "completed",
  reported: "completed",
  verified: "verified",
};

/** Buckets radiology orders into the 4 reporting pipeline stages. */
function countReportingStages(orders: RadiologyOrder[]): Record<string, number> {
  const map: Record<string, number> = { ordered: 0, in_progress: 0, completed: 0, verified: 0 };
  for (const o of orders) {
    const bucket = STAGE_ALIAS[o.status];
    if (bucket) map[bucket] = (map[bucket] ?? 0) + 1;
  }
  return map;
}

/**
 * Stitch-designed Radiology Modality & Reporting Rail: quick priority chips
 * (`All / STAT / Urgent / Routine`), 4-stage reporting pipeline with live counts,
 * and DICOM C-STORE live status indicator.
 */
export function RadiologyWorkbenchRail({
  orders,
  priorityFilter,
  statusFilter,
  onPriorityChange,
  onStatusChange,
}: {
  orders: RadiologyOrder[];
  priorityFilter: string | null;
  statusFilter: string | null;
  onPriorityChange: (priority: string | null) => void;
  onStatusChange: (status: string | null) => void;
}) {
  const counts = useMemo(() => countReportingStages(orders), [orders]);

  return (
    <Box className={styles.rail} aria-label="Radiology workflow and priority filters">
      <Box className={styles.chipRow} role="group" aria-label="Filter by priority">
        {PRIORITY_CHIPS.map((chip) => (
          <Button
            key={chip.label}
            size="xs"
            tone={
              priorityFilter === chip.value
                ? chip.value === "stat"
                  ? "danger"
                  : "primary"
                : "secondary"
            }
            onClick={() => onPriorityChange(chip.value)}
          >
            {chip.label}
          </Button>
        ))}
      </Box>

      <Box className={styles.stepGroup}>
        {REPORTING_STAGES.map((stage, idx) => {
          const active = statusFilter === stage.value;
          return (
            <Group key={stage.value} gap={6} wrap="nowrap">
              {idx > 0 && <IconChevronRight size={16} aria-hidden />}
              <UnstyledButton
                className={styles.stepButton}
                data-active={active}
                aria-pressed={active}
                onClick={() => onStatusChange(active ? null : stage.value)}
              >
                <Box component="span" className={styles.stepNum} data-active={active}>
                  {stage.num}
                </Box>
                <span>{stage.label}</span>
                <Badge size="xs" tone={active ? "primary" : "neutral"}>
                  {counts[stage.value] ?? 0}
                </Badge>
              </UnstyledButton>
            </Group>
          );
        })}
      </Box>

      <Group gap={6} wrap="nowrap">
        <Box component="span" className={styles.liveDot} aria-hidden />
        <Text size="xs" c="dimmed" ff="monospace">
          DICOM C-STORE LIVE
        </Text>
      </Group>
    </Box>
  );
}
