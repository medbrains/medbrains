import { Group, Stack, Text } from "@mantine/core";
import type { AiPreauthScrubReport } from "@medbrains/api/modules/ai";
import { IconCheck, IconCopy } from "@tabler/icons-react";
import { AiLabel, Alert, Badge, Button, Card, TextArea, toast } from "@/components/ui";

interface Props {
  report: AiPreauthScrubReport;
  onApplyJustification?: (text: string) => void;
}

/** Displays structured TPA pre-auth scrub findings, SLA/room-cap alerts, and draft actions. */
export function TpaPreauthScrubResult({ report, onApplyJustification }: Props) {
  const tone =
    report.risk_level === "high"
      ? "danger"
      : report.risk_level === "medium"
        ? "warning"
        : "success";

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group gap="xs">
          <AiLabel />
          <Badge tone={tone}>Readiness: {report.readiness_score}%</Badge>
          <Badge tone={tone}>Risk: {report.risk_level}</Badge>
        </Group>

        {report.room_rent_risk && (
          <Alert tone="danger" title="Room-rent cap proportionate deduction risk">
            {report.room_rent_risk}
          </Alert>
        )}
        {report.irdai_sla_warning && (
          <Alert tone="warning" title="IRDAI 3-hour SLA alert">
            {report.irdai_sla_warning}
          </Alert>
        )}
        {report.missing_checklist_items.length > 0 && (
          <Alert tone="warning" title="Missing checklist items">
            {report.missing_checklist_items.join(" · ")}
          </Alert>
        )}
        {report.medical_necessity_gaps.length > 0 && (
          <Text size="xs" c="dimmed">
            Gaps: {report.medical_necessity_gaps.join(" · ")}
          </Text>
        )}

        <TextArea
          label="Suggested medical necessity justification (review before sending)"
          value={report.suggested_justification}
          readOnly
          minRows={3}
        />

        <Group justify="flex-end" gap="xs">
          <Button
            size="xs"
            tone="secondary"
            leftSection={<IconCopy size={16} />}
            onClick={() => {
              void navigator.clipboard?.writeText(report.suggested_justification);
              toast.success("Justification copied to clipboard.");
            }}
          >
            Copy draft
          </Button>
          {onApplyJustification && (
            <Button
              size="xs"
              tone="primary"
              leftSection={<IconCheck size={16} />}
              onClick={() => onApplyJustification(report.suggested_justification)}
            >
              Use in PA form
            </Button>
          )}
        </Group>
      </Stack>
    </Card>
  );
}
