// The visit's header: who is in front of the doctor and what can be done with
// the visit, in one line above the summary strip and the tabs.

import { Box, Group, Text } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { PatientContextBanner } from "@/components/Patient/PatientContextBanner";
import { Badge, Button } from "@/components/ui";
import { usePatientContext } from "@/hooks/usePatientContext";
import { patientIdentitySubline } from "@/utils/patient-identity";
import styles from "../opd-encounter.module.scss";

/** Chips the summary strip below already names in full, so they are not said twice. */
const STRIP_CHIPS = ["drug-allergies", "allergies", "nka"];

interface VisitBarProps {
  patientId: string;
  /** Already masked by the reader's field access. */
  patientName: string;
  uhid: string;
  encounterId: string;
  status: string;
  backLabel: string;
  onBack: () => void;
  /** Actions, Print and Finish visit, right-aligned. */
  children: ReactNode;
}

/**
 * "UH-0001 · 58y · male · OPD 1043 (3 Dec 2026)", the line the old patient card
 * showed; just the UHID while the patient's context is loading or unavailable.
 */
function useIdentityLine(patientId: string, uhid: string) {
  const { data } = usePatientContext(patientId);
  if (!data) return uhid;
  return patientIdentitySubline({ uhid, ageYears: data.age_years, gender: data.gender, opd: data });
}

/**
 * Back, the patient's name, UHID, age and sex, the visit's status and the
 * patient's signals (MLC, consents, dues…), then the visit's actions.
 */
export function VisitBar(props: VisitBarProps) {
  const identity = useIdentityLine(props.patientId, props.uhid);
  return (
    <Group className={styles.visitBar} justify="space-between" wrap="wrap" gap="sm">
      <Group gap="sm" wrap="wrap" align="center">
        <Button
          tone="ghost"
          size="sm"
          leftSection={<IconArrowLeft size={16} />}
          onClick={props.onBack}
        >
          {props.backLabel}
        </Button>
        <Box>
          <Text component="h1" fw={600} size="lg" lh={1.2}>
            {props.patientName}
          </Text>
          <Text size="sm" c="dimmed" ff="monospace">
            {identity}
          </Text>
        </Box>
        <Badge tone="primary" size="sm" tt="capitalize">
          {props.status.replace(/_/g, " ")}
        </Badge>
        <PatientContextBanner
          patientId={props.patientId}
          hideLoadingState
          inline
          collectLane="opd"
          collectEncounterId={props.encounterId}
          omitChips={STRIP_CHIPS}
        />
      </Group>
      <Group gap="xs" wrap="wrap">
        {props.children}
      </Group>
    </Group>
  );
}
