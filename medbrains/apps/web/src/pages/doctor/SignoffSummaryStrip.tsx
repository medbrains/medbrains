import { Box, Group, SimpleGrid, Text } from "@mantine/core";
import type { PendingSignoffEntry } from "@medbrains/types";
import { verbalCountersign } from "./SignoffCard";
import styles from "./signoffs.module.scss";

export interface QueueStats {
  pending: number;
  overdueMedicoLegal: number;
  countersignOverdue: number;
  urgentTotal: number;
  typeCount: number;
}

/** Computes summary SLA counters for the doctor's sign-off queue. */
export function computeQueueStats(items: PendingSignoffEntry[]): QueueStats {
  let overdueMedicoLegal = 0;
  let countersignOverdue = 0;
  const kinds = new Set<string>();
  const now = Date.now();
  for (const it of items) {
    kinds.add(it.record_type);
    const ageHours = (now - new Date(it.created_at).getTime()) / 3_600_000;
    const isOverdueMl = ageHours > 24 && it.legal_class === "medico_legal";
    const isOverdueCs = Boolean(verbalCountersign(it)?.overdue);
    if (isOverdueMl) overdueMedicoLegal += 1;
    if (isOverdueCs) countersignOverdue += 1;
  }
  return {
    pending: items.length,
    overdueMedicoLegal,
    countersignOverdue,
    urgentTotal: overdueMedicoLegal + countersignOverdue,
    typeCount: kinds.size,
  };
}

/** 4-column Stitch Carbon KPI summary strip above the sign-off queue. */
export function SignoffSummaryStrip({ stats, error }: { stats: QueueStats; error: boolean }) {
  /** Formats a KPI counter or em-dash when the queue read failed. */
  const show = (n: number) => (error ? "—" : String(n));
  return (
    <SimpleGrid cols={{ base: 2, md: 4 }} spacing="sm">
      <Box className={styles.kpiCard} data-tone="primary">
        <Text size="xs" c="dimmed">
          Pending sign-offs
        </Text>
        <Text className={styles.kpiValue}>{show(stats.pending)}</Text>
      </Box>
      <Box
        className={styles.kpiCard}
        data-tone={!error && stats.overdueMedicoLegal > 0 ? "danger" : "neutral"}
      >
        <Text size="xs" c="dimmed">
          Overdue medico-legal
        </Text>
        <Text className={styles.kpiValue}>{show(stats.overdueMedicoLegal)}</Text>
      </Box>
      <Box
        className={styles.kpiCard}
        data-tone={!error && stats.countersignOverdue > 0 ? "warning" : "neutral"}
      >
        <Text size="xs" c="dimmed">
          Countersign overdue
        </Text>
        <Text className={styles.kpiValue}>{show(stats.countersignOverdue)}</Text>
      </Box>
      <Box className={styles.kpiCard} data-tone="neutral">
        <Group justify="space-between" align="center">
          <Text size="xs" c="dimmed">
            Queue categories
          </Text>
        </Group>
        <Text className={styles.kpiValue}>{show(stats.typeCount)}</Text>
      </Box>
    </SimpleGrid>
  );
}
