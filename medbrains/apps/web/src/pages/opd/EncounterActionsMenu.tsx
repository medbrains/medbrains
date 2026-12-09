import { Menu } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import {
  IconArrowRight,
  IconChevronDown,
  IconClipboardList,
  IconDotsVertical,
  IconMedicalCross,
  IconPrinter,
  IconUsers,
} from "@tabler/icons-react";
import { Button } from "@/components/ui";
import { AdmitToIpdButton } from "./admit-to-ipd-button";
import { GroupAppointmentModal } from "./group-appointment-modal";

interface EncounterActionsMenuProps {
  encounterId: string;
  patientId: string;
  patientName: string;
  admitControl: ReturnType<typeof useDisclosure>;
  onOpenSummary: () => void;
  canGenerateMrdCaseSheet: boolean;
  canViewMrdCaseSheets: boolean;
  hasLatestMrdCaseSheet: boolean;
  mrdPending: boolean;
  onSendToMrd: () => void;
  onOpenMrdPacket: () => void;
}

/**
 * OPD encounter Actions dropdown menu. Modals (`Admit to IPD`, `Group Appointment`)
 * are mounted OUTSIDE `<Menu>` so Mantine's dropdown close/focus handlers never
 * interfere with typing or selecting inside the opened modal.
 */
export function EncounterActionsMenu({
  encounterId,
  patientId,
  patientName,
  admitControl,
  onOpenSummary,
  canGenerateMrdCaseSheet,
  canViewMrdCaseSheets,
  hasLatestMrdCaseSheet,
  mrdPending,
  onSendToMrd,
  onOpenMrdPacket,
}: EncounterActionsMenuProps) {
  const canBookGroup = useHasPermission(P.OPD.APPOINTMENT_CREATE);
  const groupApptControl = useDisclosure(false);

  return (
    <>
      <Menu shadow="md" width={224} position="bottom-end" withinPortal>
        <Menu.Target>
          <Button
            tone="secondary"
            size="xs"
            rightSection={<IconChevronDown size={14} />}
            leftSection={<IconDotsVertical size={14} />}
          >
            Actions
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            leftSection={<IconMedicalCross size={14} />}
            onClick={() => admitControl[1].open()}
          >
            Admit to IPD
          </Menu.Item>
          {canBookGroup && (
            <Menu.Item
              leftSection={<IconUsers size={14} />}
              onClick={() => groupApptControl[1].open()}
            >
              Group Appointment
            </Menu.Item>
          )}
          <Menu.Item leftSection={<IconPrinter size={14} />} onClick={onOpenSummary}>
            Print
          </Menu.Item>
          {canGenerateMrdCaseSheet && (
            <Menu.Item
              leftSection={<IconClipboardList size={14} />}
              onClick={onSendToMrd}
              disabled={mrdPending}
            >
              {hasLatestMrdCaseSheet ? "Update MRD" : "Send to MRD"}
            </Menu.Item>
          )}
          {canViewMrdCaseSheets && hasLatestMrdCaseSheet && (
            <Menu.Item leftSection={<IconArrowRight size={14} />} onClick={onOpenMrdPacket}>
              MRD Packet
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>

      <AdmitToIpdButton
        encounterId={encounterId}
        patientName={patientName}
        control={admitControl}
        hideTrigger
      />
      {canBookGroup && (
        <GroupAppointmentModal patientId={patientId} control={groupApptControl} hideTrigger />
      )}
    </>
  );
}
