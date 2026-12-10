import { Box, Group, Stack, Text } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { type BedDashboardRow, P, PATIENT_NAME_FIELD_ACCESS_KEYS } from "@medbrains/types";
import { IconBed } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useProtectedFieldAccess } from "@/components";
import { Badge, Button, Input } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";
import { protectedIpdPatientName } from "@/pages/ipd/shared";
import { ipdService } from "@/services/ipd.service";

/**
 * Stitch-designed ICU Bed & Admission Selector Strip: shows 1-click occupied
 * bed chips (ICU beds prioritized first) when the user holds `P.IPD.BED_DASHBOARD_VIEW`,
 * while keeping direct Admission ID entry available for every ICU clinician.
 */
export function IcuBedPickerStrip({
  admissionId,
  onChange,
}: {
  admissionId: string;
  onChange: (id: string) => void;
}) {
  const canViewBeds = useHasPermission(P.IPD.BED_DASHBOARD_VIEW);
  const nameAccess = useProtectedFieldAccess(undefined, PATIENT_NAME_FIELD_ACCESS_KEYS);

  const bedsQuery = useQuery({
    queryKey: ["ipd-bed-dashboard-beds", { status: "occupied" }],
    queryFn: () => ipdService.bedDashboardBeds({ status: "occupied" }),
    enabled: canViewBeds,
  });

  const occupiedBeds = useMemo(() => {
    const raw = Array.isArray(bedsQuery.data) ? (bedsQuery.data as BedDashboardRow[]) : [];
    const rows = raw.filter((b) => Boolean(b.admission_id));
    return [...rows].sort((a, b) => {
      const aIcu = /icu|nicu|picu|hdu/i.test(`${a.ward_name ?? ""} ${a.bed_name}`) ? 1 : 0;
      const bIcu = /icu|nicu|picu|hdu/i.test(`${b.ward_name ?? ""} ${b.bed_name}`) ? 1 : 0;
      return bIcu - aIcu;
    });
  }, [bedsQuery.data]);

  return (
    <Box className={styles.rail} aria-label="ICU bed and admission selector">
      <Stack gap="xs" style={{ flex: 1 }}>
        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Group gap="xs" align="center" wrap="wrap">
            <Input
              size="xs"
              leftSection={<IconBed size={14} />}
              aria-label="Admission ID"
              placeholder="Select an occupied bed or paste admission ID..."
              value={admissionId}
              onChange={(e) => onChange(e.currentTarget.value)}
              style={{ minWidth: 280 }}
            />
            {admissionId && (
              <Button size="xs" tone="ghost" onClick={() => onChange("")}>
                Clear
              </Button>
            )}
          </Group>
          <Group gap={6} wrap="nowrap">
            <Box component="span" className={styles.liveDot} aria-hidden />
            <Text size="xs" c="dimmed" ff="monospace">
              ICU MONITORING · LIVE
            </Text>
          </Group>
        </Group>

        {canViewBeds && occupiedBeds.length > 0 && (
          <Box className={styles.chipRow} role="group" aria-label="Occupied beds">
            {occupiedBeds.slice(0, 10).map((bed) => {
              const id = bed.admission_id ?? "";
              const active = admissionId === id;
              const patient = protectedIpdPatientName(bed.patient_name, nameAccess);
              return (
                <Button
                  key={bed.bed_state_id}
                  size="xs"
                  tone={active ? "primary" : "secondary"}
                  onClick={() => onChange(id)}
                >
                  {`${bed.bed_name} · ${patient}`}
                </Button>
              );
            })}
            {occupiedBeds.length > 10 && (
              <Badge size="xs" tone="neutral">
                {`+${occupiedBeds.length - 10} beds`}
              </Badge>
            )}
          </Box>
        )}
      </Stack>
    </Box>
  );
}
