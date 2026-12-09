// Stitch Enterprise Carbon Lab Order Pipeline Rail (keyboard-accessible, zero raw hex).

import { Box, Group, Text, UnstyledButton } from "@mantine/core";
import type { LabOrder } from "@medbrains/types";
import { IconChevronRight } from "@tabler/icons-react";
import { useMemo } from "react";
import { Badge } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";

const PIPELINE_STEPS = [
  { num: 1, value: "ordered", label: "Ordered" },
  { num: 2, value: "sample_collected", label: "Collected & Barcoded" },
  { num: 3, value: "processing", label: "In Analyzer / Entry" },
  { num: 4, value: "completed", label: "Completed" },
  { num: 5, value: "verified", label: "Verified & Released" },
] as const;

/**
 * Stitch-designed horizontal Lab pipeline rail with live stage counts,
 * keyboard-accessible status filtering, and HL7/ASTM live status badge.
 */
export function OrderStatusPipeline({
  orders,
  activeStatus,
  onStatusClick,
}: {
  orders: LabOrder[];
  activeStatus: string | null;
  onStatusClick: (status: string) => void;
}) {
  const counts = useMemo(() => {
    const map: Record<string, number> = { cancelled: 0 };
    for (const s of PIPELINE_STEPS) map[s.value] = 0;
    for (const o of orders) {
      const current = map[o.status];
      if (current !== undefined) map[o.status] = current + 1;
    }
    return map;
  }, [orders]);

  return (
    <Box className={styles.rail} aria-label="Laboratory order pipeline">
      <Box className={styles.stepGroup}>
        {PIPELINE_STEPS.map((step, idx) => {
          const active = activeStatus === step.value;
          const count = counts[step.value] ?? 0;
          return (
            <Group key={step.value} gap={6} wrap="nowrap">
              {idx > 0 && <IconChevronRight size={13} aria-hidden />}
              <UnstyledButton
                className={styles.stepButton}
                data-active={active}
                aria-pressed={active}
                onClick={() => onStatusClick(step.value)}
              >
                <Box component="span" className={styles.stepNum} data-active={active}>
                  {step.num}
                </Box>
                <span>{step.label}</span>
                <Badge size="xs" tone={active ? "primary" : "neutral"}>
                  {count}
                </Badge>
              </UnstyledButton>
            </Group>
          );
        })}
        {(counts.cancelled ?? 0) > 0 && (
          <UnstyledButton
            className={styles.stepButton}
            data-active={activeStatus === "cancelled"}
            aria-pressed={activeStatus === "cancelled"}
            onClick={() => onStatusClick("cancelled")}
          >
            <span>Cancelled</span>
            <Badge size="xs" tone="neutral">
              {counts.cancelled}
            </Badge>
          </UnstyledButton>
        )}
      </Box>

      <Group gap={6} wrap="nowrap">
        <Box component="span" className={styles.liveDot} aria-hidden />
        <Text size="xs" c="dimmed" ff="monospace">
          HL7 · ASTM LIVE
        </Text>
      </Group>
    </Box>
  );
}
