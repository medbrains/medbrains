import { Group, Stack, Text } from "@mantine/core";
import { type AiIpdLeakageAuditReport, aiApi } from "@medbrains/api/modules/ai";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  AiLabel,
  AiOrb,
  AiThinkingLoader,
  Alert,
  Badge,
  Button,
  Card,
  Table,
  toast,
} from "@/components/ui";
import { useAiEnabled } from "@/hooks/useAiEnabled";

interface Props {
  admissionId: string;
}

/**
 * Pre-discharge AI IPD revenue leakage auditor (`MB-259`).
 * Cross-checks OT, MAR, lab, and consumable events against billed invoice lines.
 * Renders nothing when AI is switched off; never auto-posts charges.
 */
export function IpdLeakageAuditPanel({ admissionId }: Props) {
  const { enabled } = useAiEnabled();
  const [report, setReport] = useState<AiIpdLeakageAuditReport | null>(null);

  const auditMutation = useMutation({
    mutationFn: () => aiApi.auditIpdLeakage({ admission_id: admissionId }),
    onSuccess: (data) => {
      setReport(data);
      toast.success(data.summary, { title: "Leakage audit complete" });
    },
    onError: (err: Error) => toast.error(err.message, { title: "Leakage audit failed" }),
  });

  if (!enabled) return null;

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="xs">
            <AiOrb variant="halo" size={18} state={auditMutation.isPending ? "thinking" : "idle"} />
            <AiLabel />
            <Text size="xs" fw={600}>
              Pre-discharge IPD revenue leakage check (OT / MAR / labs / consumables vs billed
              lines)
            </Text>
          </Group>
          <Button
            size="xs"
            tone="accent"
            loading={auditMutation.isPending}
            onClick={() => auditMutation.mutate()}
          >
            Run AI Leakage Audit
          </Button>
        </Group>

        {auditMutation.isPending && (
          <AiThinkingLoader
            variant="glass"
            size={20}
            label="Comparing performed inpatient events against current invoice lines…"
          />
        )}

        {report && (
          <Stack gap="xs">
            <Alert
              tone={report.flagged_items.length > 0 ? "warning" : "success"}
              title={
                report.flagged_items.length > 0
                  ? `${report.flagged_items.length} potentially unbilled item(s) found`
                  : "No unbilled items flagged"
              }
            >
              {report.summary}
            </Alert>

            {report.flagged_items.length > 0 && (
              <Table striped>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Category</Table.Th>
                    <Table.Th>Item</Table.Th>
                    <Table.Th>Evidence</Table.Th>
                    <Table.Th>Suggested action</Table.Th>
                    <Table.Th>Confidence</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {report.flagged_items.map((item, idx) => (
                    <Table.Tr key={`${item.category}-${item.description}-${idx}`}>
                      <Table.Td>
                        <Badge tone="neutral" size="xs">
                          {item.category}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" fw={600}>
                          {item.description}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs">{item.evidence}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" c="dimmed">
                          {item.suggested_action}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Badge tone={item.confidence === "high" ? "danger" : "warning"} size="xs">
                          {item.confidence}
                        </Badge>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
