import { Box, Group, SimpleGrid, Text } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { type BedDashboardSummary, P } from "@medbrains/types";
import { IconUserPlus } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";
import { ipdService } from "@/services/ipd.service";

/**
 * Stitch-designed IPD Ward Occupancy & Shift Command Strip.
 * Strictly permission-gated: bed summary only fetches with `P.IPD.BED_DASHBOARD_VIEW`,
 * and Admit Patient only renders with `P.IPD.ADMISSIONS_CREATE`.
 */
export function IpdWardCommandStrip() {
  const navigate = useNavigate();
  const canViewSummary = useHasPermission(P.IPD.BED_DASHBOARD_VIEW);
  const canAdmit = useHasPermission(P.IPD.ADMISSIONS_CREATE);

  const { data: summary, isError } = useQuery({
    queryKey: ["ipd-bed-dashboard-summary"],
    queryFn: () => ipdService.bedDashboardSummary(),
    enabled: canViewSummary,
  });

  const totals = useMemo(() => {
    const rows = (summary ?? []) as BedDashboardSummary[];
    let total = 0;
    let occupied = 0;
    let clean = 0;
    let dirty = 0;
    let blocked = 0;
    for (const r of rows) {
      total += r.total;
      occupied += r.occupied;
      clean += r.vacant_clean;
      dirty += r.vacant_dirty;
      blocked += r.blocked + r.maintenance;
    }
    const pct = total > 0 ? Math.round((occupied / total) * 100) : 0;
    return { total, occupied, clean, dirty, blocked, pct };
  }, [summary]);

  if (!canViewSummary && !canAdmit) return null;

  return (
    <Box className={styles.rail} aria-label="Ward occupancy summary">
      {canViewSummary && !isError ? (
        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs" style={{ flex: 1 }}>
          <Box className={styles.statCard} data-tone="primary">
            <Text size="xs" c="dimmed">
              Occupied beds
            </Text>
            <Text className={styles.statNum}>
              {`${totals.occupied} / ${totals.total} · ${totals.pct}%`}
            </Text>
          </Box>
          <Box className={styles.statCard} data-tone="success">
            <Text size="xs" c="dimmed">
              Vacant · Ready
            </Text>
            <Text className={styles.statNum}>{totals.clean}</Text>
          </Box>
          <Box className={styles.statCard} data-tone={totals.dirty > 0 ? "warning" : "neutral"}>
            <Text size="xs" c="dimmed">
              Cleaning / Turnaround
            </Text>
            <Text className={styles.statNum}>{totals.dirty}</Text>
          </Box>
          <Box className={styles.statCard} data-tone={totals.blocked > 0 ? "danger" : "neutral"}>
            <Text size="xs" c="dimmed">
              Blocked / Maintenance
            </Text>
            <Text className={styles.statNum}>{totals.blocked}</Text>
          </Box>
        </SimpleGrid>
      ) : (
        <Group gap={6}>
          <Box component="span" className={styles.liveDot} aria-hidden />
          <Text size="xs" c="dimmed" ff="monospace">
            INPATIENT WORKSPACE
          </Text>
        </Group>
      )}
      {canAdmit && (
        <Button
          tone="primary"
          size="sm"
          leftSection={<IconUserPlus size={15} />}
          onClick={() => navigate("/ipd/new")}
        >
          Admit Patient
        </Button>
      )}
    </Box>
  );
}
