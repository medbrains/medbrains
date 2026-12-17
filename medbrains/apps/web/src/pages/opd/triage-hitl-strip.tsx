// OpdTriageHitlStrip — in-place deterministic triage acuity helper with HITL acknowledgement.

import { Group, Stack, Text } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import {
  P,
  type TriageAcuity,
  type TriageAssessment,
  type TriageVitalsInput,
  type Vital,
} from "@medbrains/types";
import { IconAlertTriangle, IconCheck, IconSparkles } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Badge, type BadgeTone, Button, Checkbox, Panel } from "@/components/ui";
import { opdService } from "@/services/opd.service";

interface TriageResultRecord {
  vitalId: string;
  assessment: TriageAssessment;
  acknowledged: boolean;
}

/** Converts an OPD Vital reading and red-flag toggle into a validated triage API payload. */
export function buildTriageVitalsInput(vital: Vital, redFlagSymptom: boolean): TriageVitalsInput {
  const parsedTemp = vital.temperature !== null ? Number(vital.temperature) : Number.NaN;
  const tempTenths = Number.isFinite(parsedTemp) ? Math.round(parsedTemp * 10) : null;
  return {
    spo2_pct: vital.spo2,
    systolic_bp: vital.systolic_bp,
    heart_rate: vital.pulse,
    temp_tenths_c: tempTenths,
    red_flag_symptom: redFlagSymptom,
  };
}

/** Maps a deterministic triage acuity tier to its semantic badge tone and label. */
export function triageBadgeMeta(acuity: TriageAcuity): { tone: BadgeTone; label: string } {
  if (acuity === "RedImmediate") return { tone: "danger", label: "Red — Immediate" };
  if (acuity === "YellowUrgent") return { tone: "warning", label: "Yellow — Urgent" };
  return { tone: "success", label: "Green — Routine" };
}

/** Renders the assessed triage acuity card with inline HITL acknowledge / clear controls. */
function TriageAssessmentCard({
  record,
  onAcknowledge,
  onClear,
}: {
  record: TriageResultRecord;
  onAcknowledge: () => void;
  onClear: () => void;
}) {
  const { assessment, acknowledged } = record;
  const meta = triageBadgeMeta(assessment.acuity);

  return (
    <Stack gap="xs">
      {assessment.escalate_immediately && (
        <Alert
          tone="danger"
          icon={<IconAlertTriangle size={16} aria-hidden="true" />}
          title="Immediate clinical escalation required"
        >
          {assessment.reason}
        </Alert>
      )}
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Group gap="xs">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          <Text size="xs" c="dimmed">
            {assessment.reason}
          </Text>
        </Group>
        <Group gap="xs">
          {acknowledged ? (
            <Badge tone="success" leftSection={<IconCheck size={16} aria-hidden="true" />}>
              Clinician acknowledged
            </Badge>
          ) : (
            <Button
              tone={assessment.escalate_immediately ? "danger" : "primary"}
              size="xs"
              leftSection={<IconCheck size={16} aria-hidden="true" />}
              onClick={onAcknowledge}
            >
              {assessment.escalate_immediately ? "Acknowledge Escalation" : "Acknowledge Triage"}
            </Button>
          )}
          <Button tone="ghost" size="xs" onClick={onClear}>
            Clear
          </Button>
        </Group>
      </Group>
    </Stack>
  );
}

/**
 * Clean in-place triage acuity bar inside the OPD Vitals tab.
 * Zero background calls until clicked; requires `P.OPD.VITALS_CREATE` matching the backend route.
 */
export function OpdTriageHitlStrip({ latestVital }: { latestVital: Vital }) {
  const canClassify = useHasPermission(P.OPD.VITALS_CREATE);
  const [redFlag, setRedFlag] = useState(false);
  const [record, setRecord] = useState<TriageResultRecord | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: TriageVitalsInput) => opdService.classifyOpdTriage(payload),
    onSuccess: (assessment) => {
      setRecord({ vitalId: latestVital.id, assessment, acknowledged: false });
    },
  });

  if (!canClassify) return null;

  const activeRecord = record?.vitalId === latestVital.id ? record : null;

  /** Runs deterministic server-side triage classification on the latest recorded vital. */
  const handleClassify = () => {
    mutation.mutate(buildTriageVitalsInput(latestVital, redFlag));
  };

  /** Records human-in-the-loop clinician acknowledgement of the current triage assessment. */
  const handleAcknowledge = () => {
    setRecord((prev) => (prev ? { ...prev, acknowledged: true } : null));
  };

  /** Clears the current triage assessment card and any mutation error. */
  const handleClear = () => {
    setRecord(null);
    mutation.reset();
  };

  return (
    <Panel
      title="AI Triage Acuity (HITL)"
      actions={
        <Button
          tone="accent"
          size="xs"
          leftSection={<IconSparkles size={16} aria-hidden="true" />}
          loading={mutation.isPending}
          onClick={handleClassify}
        >
          Classify Triage
        </Button>
      }
    >
      <Stack gap="xs">
        <Checkbox
          label="Red-flag symptom reported (chest pain, stroke signs, severe distress)"
          checked={redFlag}
          onChange={(event) => setRedFlag(event.currentTarget.checked)}
        />
        {mutation.isError && (
          <Alert tone="danger" title="Triage classification failed">
            {mutation.error instanceof Error
              ? mutation.error.message
              : "Server rejected vitals or could not be reached."}
          </Alert>
        )}
        {activeRecord && (
          <TriageAssessmentCard
            record={activeRecord}
            onAcknowledge={handleAcknowledge}
            onClear={handleClear}
          />
        )}
      </Stack>
    </Panel>
  );
}
