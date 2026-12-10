import { Anchor, Box, Card, Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { useHasAllPermissions } from "@medbrains/stores";
import { P, type Patient, type VitalHistoryPoint } from "@medbrains/types";
import { IconArrowRight, IconHeartbeat, IconHistory } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { PartErrorBoundary } from "@/components/PartErrorBoundary";
import { Badge } from "@/components/ui";
import styles from "@/components/ui/workbench-strip.module.scss";
import { opdService } from "@/services/opd.service";
import { patientDetailService } from "@/services/patientDetail.service";
import { formatDate } from "./shared";

/** Returns a valid encounter link for OPD encounters; falls back to the visits tab otherwise. */
function visitHref(patientId: string, v: { id: string; encounter_type: string }): string {
  if (v.encounter_type === "opd") return `/opd/encounters/${v.id}`;
  return `/patients/${patientId}#visits`;
}

/**
 * Stitch-designed Patient 360 Clinical Snapshot: Recent Visits & Active Care
 * on the left, Latest Vitals Carbon tiles on the right. Every query is strictly
 * gated on the exact permission its endpoint requires.
 */
export function PatientOverviewSnapshot({ patient }: { patient: Patient }) {
  const canReadVitals = useHasAllPermissions([P.OPD.VITALS_LIST, P.PATIENTS.VIEW]);

  const visitsQuery = useQuery({
    queryKey: ["patient-visits", patient.id],
    queryFn: () => patientDetailService.listPatientVisits(patient.id),
    enabled: patient.id.length > 0,
  });

  const vitalsQuery = useQuery({
    queryKey: ["patient-vitals-history", patient.id, "timeline"],
    queryFn: () => opdService.listPatientVitalsHistory(patient.id),
    enabled: canReadVitals && patient.id.length > 0,
  });

  const visits = Array.isArray(visitsQuery.data) ? visitsQuery.data : [];
  const vitals = Array.isArray(vitalsQuery.data) ? vitalsQuery.data : [];

  const recentVisits = visits.slice(0, 4);
  const latestVital: VitalHistoryPoint | undefined = vitals[0];

  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md" mb="md">
      <PartErrorBoundary label="Recent visits">
        <Card withBorder padding="sm">
          <Group justify="space-between" mb="xs">
            <Group gap={6}>
              <IconHistory size={16} aria-hidden />
              <Title order={5}>Recent Visits &amp; Active Care</Title>
            </Group>
            <Badge size="xs" tone="neutral">
              {`${visits.length} encounter${visits.length === 1 ? "" : "s"}`}
            </Badge>
          </Group>
          {recentVisits.length === 0 ? (
            <Text size="sm" c="dimmed">
              No visits recorded yet.
            </Text>
          ) : (
            <Stack gap="xs">
              {recentVisits.map((v) => (
                <Box key={v.id} className={styles.statCard} data-tone="primary">
                  <Group justify="space-between" wrap="nowrap" gap="xs">
                    <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                      <Badge size="xs" tone="primary">
                        {v.encounter_type.toUpperCase()}
                      </Badge>
                      <Text size="sm" fw={600} lineClamp={1}>
                        {v.chief_complaint || v.status.replace(/_/g, " ")}
                      </Text>
                    </Group>
                    <Anchor component={Link} to={visitHref(patient.id, v)} size="xs" fw={600}>
                      <Group gap={2} wrap="nowrap">
                        <span>Open</span>
                        <IconArrowRight size={12} aria-hidden />
                      </Group>
                    </Anchor>
                  </Group>
                  <Text size="xs" c="dimmed" ff="monospace">
                    {formatDate(v.encounter_date ?? v.created_at)} · {v.status.replace(/_/g, " ")}
                  </Text>
                </Box>
              ))}
            </Stack>
          )}
        </Card>
      </PartErrorBoundary>

      {canReadVitals && (
        <PartErrorBoundary label="Latest vitals">
          <LatestVitalsCard vital={latestVital} />
        </PartErrorBoundary>
      )}
    </SimpleGrid>
  );
}

/** Right-side Stitch Carbon Latest Vitals tile panel (BP, HR, Temp, SpO2, BMI). */
function LatestVitalsCard({ vital }: { vital?: VitalHistoryPoint }) {
  return (
    <Card withBorder padding="sm">
      <Group justify="space-between" mb="xs">
        <Group gap={6}>
          <IconHeartbeat size={16} aria-hidden />
          <Title order={5}>Latest Vitals</Title>
        </Group>
        {vital && (
          <Text size="xs" c="dimmed" ff="monospace">
            {formatDate(vital.recorded_at)}
          </Text>
        )}
      </Group>
      {!vital ? (
        <Text size="sm" c="dimmed">
          No vitals recorded yet.
        </Text>
      ) : (
        <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="xs">
          <Box className={styles.statCard} data-tone="success">
            <Text size="xs" c="dimmed">
              BP (mmHg)
            </Text>
            <Text className={styles.statNum}>
              {vital.systolic_bp && vital.diastolic_bp
                ? `${vital.systolic_bp}/${vital.diastolic_bp}`
                : "—"}
            </Text>
          </Box>
          <Box className={styles.statCard} data-tone="primary">
            <Text size="xs" c="dimmed">
              Pulse (bpm)
            </Text>
            <Text className={styles.statNum}>{vital.pulse ?? "—"}</Text>
          </Box>
          <Box className={styles.statCard} data-tone="neutral">
            <Text size="xs" c="dimmed">
              Temp
            </Text>
            <Text className={styles.statNum}>{vital.temperature ?? "—"}</Text>
          </Box>
          <Box className={styles.statCard} data-tone="success">
            <Text size="xs" c="dimmed">
              SpO2 (%)
            </Text>
            <Text className={styles.statNum}>{vital.spo2 != null ? `${vital.spo2}%` : "—"}</Text>
          </Box>
          <Box className={styles.statCard} data-tone="neutral">
            <Text size="xs" c="dimmed">
              BMI (kg/m²)
            </Text>
            <Text className={styles.statNum}>{vital.bmi ?? "—"}</Text>
          </Box>
        </SimpleGrid>
      )}
    </Card>
  );
}
