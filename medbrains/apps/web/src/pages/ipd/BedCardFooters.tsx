import { Box, Group, Select, Stack } from "@mantine/core";
import type { BedDashboardRow, BedReservation } from "@medbrains/types";
import { BED_BOARD_MUTABLE_STATUS_VALUES } from "@medbrains/types";
import { IconArrowsExchange, IconBookmark, IconCheck, IconUserPlus } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui";
import { ipdAdmissionWorkspaceTabRoute } from "../ipd-workspace";
import styles from "./bed-census.module.scss";
import { bedDashboardStatusLabel } from "./shared";

interface OccupiedFooterProps {
  admissionId: string;
  patientId: string | null;
  canViewAdmissions: boolean;
  canManageBeds: boolean;
  onNavigate: (path: string) => void;
  onTransfer: (admissionId: string, patientId: string) => void;
}

/** Quick-action footer for an occupied bed: Open Chart, Vitals, MAR, Transfer, Start Discharge. */
export function OccupiedBedFooter({
  admissionId,
  patientId,
  canViewAdmissions,
  canManageBeds,
  onNavigate,
  onTransfer,
}: OccupiedFooterProps) {
  const { t } = useTranslation("ipd");
  return (
    <Stack gap={6}>
      {canViewAdmissions && (
        <Box className={styles.actionRow}>
          <Button
            tone="secondary"
            size="compact-xs"
            onClick={() => onNavigate(ipdAdmissionWorkspaceTabRoute(admissionId, "overview"))}
          >
            Open Chart
          </Button>
          <Button
            tone="secondary"
            size="compact-xs"
            onClick={() => onNavigate(ipdAdmissionWorkspaceTabRoute(admissionId, "nursing"))}
          >
            Vitals
          </Button>
          <Button
            tone="secondary"
            size="compact-xs"
            onClick={() => onNavigate(ipdAdmissionWorkspaceTabRoute(admissionId, "mar"))}
          >
            MAR
          </Button>
        </Box>
      )}
      <Group gap="xs" wrap="wrap">
        {canManageBeds && patientId && (
          <Button
            tone="ghost"
            size="compact-xs"
            leftSection={<IconArrowsExchange size={16} />}
            onClick={() => onTransfer(admissionId, patientId)}
          >
            {t("bedDashboard.actions.transfer")}
          </Button>
        )}
        {canViewAdmissions && (
          <Button
            tone="ghost"
            size="compact-xs"
            onClick={() => onNavigate(ipdAdmissionWorkspaceTabRoute(admissionId, "discharge"))}
          >
            Start Discharge
          </Button>
        )}
      </Group>
    </Stack>
  );
}

interface VacantFooterProps {
  bed: BedDashboardRow;
  held?: BedReservation;
  canAdmit: boolean;
  canManageBeds: boolean;
  canReserveBeds: boolean;
  releasePending: boolean;
  onNavigate: (path: string) => void;
  onOpenHold: (bed: BedDashboardRow) => void;
  onReleaseHold: (holdId: string) => void;
  onStatusChange: (bed: BedDashboardRow, status: string) => void;
}

/** Action footer for vacant, cleaning, blocked, or held beds. */
export function VacantBedFooter({
  bed,
  held,
  canAdmit,
  canManageBeds,
  canReserveBeds,
  releasePending,
  onNavigate,
  onOpenHold,
  onReleaseHold,
  onStatusChange,
}: VacantFooterProps) {
  const { t } = useTranslation("ipd");
  const status = bed.bed_status;
  return (
    <Stack gap={6}>
      {status === "vacant_clean" && !held && canAdmit && (
        <Button
          tone="secondary"
          size="xs"
          fullWidth
          leftSection={<IconUserPlus size={16} />}
          onClick={() => {
            const q = new URLSearchParams();
            if (bed.ward_id) q.set("ward_id", bed.ward_id);
            if (bed.bed_location_id) q.set("bed_id", bed.bed_location_id);
            onNavigate(`/ipd/new?${q.toString()}`);
          }}
        >
          Assign Patient
        </Button>
      )}
      {status === "vacant_dirty" && canManageBeds && (
        <Button
          tone="secondary"
          size="xs"
          fullWidth
          leftSection={<IconCheck size={16} />}
          onClick={() => onStatusChange(bed, "vacant_clean")}
        >
          Mark Ready
        </Button>
      )}
      <Group gap="xs" justify="space-between" wrap="nowrap">
        {canReserveBeds &&
          (held ? (
            <Button
              tone="ghost"
              size="compact-xs"
              loading={releasePending}
              onClick={() => onReleaseHold(held.id)}
            >
              {t("bedDashboard.hold.release")}
            </Button>
          ) : (
            status === "vacant_clean" && (
              <Button
                tone="ghost"
                size="compact-xs"
                leftSection={<IconBookmark size={16} />}
                onClick={() => onOpenHold(bed)}
              >
                {t("bedDashboard.hold.action")}
              </Button>
            )
          ))}
        {canManageBeds && (
          <Select
            size="xs"
            style={{ flex: 1 }}
            placeholder={t("placeholder.changeStatus")}
            data={BED_BOARD_MUTABLE_STATUS_VALUES.filter((s) => s !== status).map((s) => ({
              value: s,
              label: bedDashboardStatusLabel(t, s),
            }))}
            onChange={(val) => {
              if (val) onStatusChange(bed, val);
            }}
            clearable
          />
        )}
      </Group>
    </Stack>
  );
}
