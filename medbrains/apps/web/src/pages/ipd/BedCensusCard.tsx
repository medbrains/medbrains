import { Box, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import type { BedDashboardRow, BedReservation } from "@medbrains/types";
import { IconBookmark } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { OperationalSignal } from "@/components";
import { Badge } from "@/components/ui";
import { OccupiedBedFooter, VacantBedFooter } from "./BedCardFooters";
import styles from "./bed-census.module.scss";
import {
  bedDashboardSignalLabel,
  bedDashboardStatusIcon,
  bedDashboardStatusLabel,
  bedDashboardStatusShape,
  bedDashboardStatusTone,
} from "./shared";

interface BedCensusCardProps {
  bed: BedDashboardRow;
  held?: BedReservation;
  patientName: string;
  patientUhid: string;
  canViewAdmissions: boolean;
  canAdmit: boolean;
  canManageBeds: boolean;
  canReserveBeds: boolean;
  releasePending: boolean;
  onTransfer: (admissionId: string, patientId: string) => void;
  onOpenHold: (bed: BedDashboardRow) => void;
  onReleaseHold: (holdId: string) => void;
  onStatusChange: (bed: BedDashboardRow, status: string) => void;
}

/**
 * Stitch-designed IPD Ward Census bed card (`BED 101` style): solid Carbon card
 * for occupied beds with 1-click Open Chart / Vitals / MAR / Transfer / Discharge
 * actions; dashed Carbon card for Vacant Ready (`Assign Patient`) and Cleaning
 * (`Mark Ready`) beds. Every control keeps its exact permission gate.
 */
export function BedCensusCard({
  bed,
  held,
  patientName,
  patientUhid,
  canViewAdmissions,
  canAdmit,
  canManageBeds,
  canReserveBeds,
  releasePending,
  onTransfer,
  onOpenHold,
  onReleaseHold,
  onStatusChange,
}: BedCensusCardProps) {
  const { t } = useTranslation("ipd");
  const navigate = useNavigate();
  const status = bed.bed_status;
  const admissionId = bed.admission_id;

  return (
    <Box className={styles.bedCard} data-state={status}>
      <Stack gap={6}>
        <Group justify="space-between" align="center" gap="xs" wrap="nowrap">
          <Text className={styles.bedTitle}>{bed.bed_name}</Text>
          <OperationalSignal
            icon={bedDashboardStatusIcon(status)}
            label={bedDashboardSignalLabel(t, status)}
            shape={bedDashboardStatusShape(status)}
            size="xs"
            tone={bedDashboardStatusTone(status)}
            value={bedDashboardStatusLabel(t, status)}
          />
        </Group>

        {admissionId ? (
          <Stack gap={2}>
            <Group justify="space-between" align="baseline" wrap="nowrap" gap="xs">
              {canViewAdmissions ? (
                <UnstyledButton
                  type="button"
                  onClick={() => navigate(`/ipd/admissions/${admissionId}`)}
                  style={{ textAlign: "left", minWidth: 0 }}
                >
                  <Text size="sm" fw={700} lineClamp={1}>
                    {patientName}
                  </Text>
                </UnstyledButton>
              ) : (
                <Text size="sm" fw={700} lineClamp={1}>
                  {patientName}
                </Text>
              )}
              <Text size="xs" c="dimmed" ff="monospace">
                {patientUhid}
              </Text>
            </Group>
            <Text size="xs" c="dimmed" lineClamp={1}>
              {bed.ward_name ?? t("bedDashboard.unassignedWard")} ·{" "}
              {bed.bed_type_name ?? t("bedDashboard.noBedType")}
            </Text>
          </Stack>
        ) : (
          <Stack gap={4}>
            <Text size="xs" c="dimmed">
              {bed.ward_name ?? t("bedDashboard.unassignedWard")} ·{" "}
              {bed.bed_type_name ?? t("bedDashboard.noBedType")}
            </Text>
            <Box className={styles.infoBox}>
              <Text size="xs" c="dimmed">
                {status === "vacant_clean"
                  ? "Sanitized & ready for admission"
                  : status === "vacant_dirty"
                    ? "Housekeeping in progress"
                    : bed.blocked_reason || t("bedDashboard.patient.noActiveAdmission")}
              </Text>
            </Box>
          </Stack>
        )}

        {held && (
          <Group gap={6} wrap="wrap">
            <Badge size="xs" tone="warning" leftSection={<IconBookmark size={16} />}>
              {t("bedDashboard.hold.signalValue")}
            </Badge>
            <Text size="xs" c="dimmed" lineClamp={1}>
              {t("bedDashboard.hold.untilLabel", {
                until: new Date(held.reserved_until).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
              })}
            </Text>
          </Group>
        )}
      </Stack>

      {admissionId ? (
        <OccupiedBedFooter
          admissionId={admissionId}
          patientId={bed.patient_id}
          canViewAdmissions={canViewAdmissions}
          canManageBeds={canManageBeds}
          onNavigate={(path) => navigate(path)}
          onTransfer={onTransfer}
        />
      ) : (
        <VacantBedFooter
          bed={bed}
          held={held}
          canAdmit={canAdmit}
          canManageBeds={canManageBeds}
          canReserveBeds={canReserveBeds}
          releasePending={releasePending}
          onNavigate={(path) => navigate(path)}
          onOpenHold={onOpenHold}
          onReleaseHold={onReleaseHold}
          onStatusChange={onStatusChange}
        />
      )}
    </Box>
  );
}
