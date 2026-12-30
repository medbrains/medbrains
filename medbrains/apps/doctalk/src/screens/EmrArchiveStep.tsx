/**
 * Step 4 (Export & Archive) panel for DocTalk EMR: clinic handoffs and signed case sheet archive.
 */
import { Alert, Badge, Box, Button, Card, Group, Stack, Table, Text } from "@mantine/core";
import {
  IconArrowRight,
  IconBrandWhatsapp,
  IconCashRegister,
  IconFileExport,
  IconFlask,
  IconPill,
  IconPrinter,
} from "@tabler/icons-react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import type { CaseSheetRecord } from "../store/clinicTypes";

export interface EmrArchiveStepProps {
  clinicName: string;
  doctorName: string;
  activePatientPhone: string;
  caseSheets: CaseSheetRecord[];
  pendingRxCount: number;
  pendingLabsCount: number;
  pendingBillsCount: number;
  onNavigateTab?: (tab: "queue" | "pharmacy" | "labs" | "billing") => void;
  onConvertSheet: (sheet: CaseSheetRecord) => void;
  onPrintCaseSheet: (sheet: CaseSheetRecord) => void;
}

/** Renders next-step clinic handoff shortcuts and the archive of signed case sheets. */
export function EmrArchiveStep({
  clinicName,
  doctorName,
  activePatientPhone,
  caseSheets,
  pendingRxCount,
  pendingLabsCount,
  pendingBillsCount,
  onNavigateTab,
  onConvertSheet,
  onPrintCaseSheet,
}: EmrArchiveStepProps) {
  return (
    <Stack gap="md" mt="md">
      <Card withBorder padding="md">
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Box>
            <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
              Next Clinic Handoff
            </Text>
            <Text size="sm" fw={600}>
              Continue this patient's journey across Pharmacy, Labs, Billing, or Queue
            </Text>
          </Box>
          <Group gap="xs" wrap="wrap">
            <Button
              size="xs"
              variant="light"
              color="blue"
              leftSection={<IconPill size={14} />}
              onClick={() => onNavigateTab?.("pharmacy")}
            >
              Dispense Rx ({pendingRxCount})
            </Button>
            <Button
              size="xs"
              variant="light"
              color="teal"
              leftSection={<IconFlask size={14} />}
              onClick={() => onNavigateTab?.("labs")}
            >
              Lab Orders ({pendingLabsCount})
            </Button>
            <Button
              size="xs"
              variant="light"
              color="green"
              leftSection={<IconCashRegister size={14} />}
              onClick={() => onNavigateTab?.("billing")}
            >
              Collect UPI / Bill ({pendingBillsCount})
            </Button>
            <Button
              size="xs"
              rightSection={<IconArrowRight size={14} />}
              onClick={() => onNavigateTab?.("queue")}
            >
              Next Patient in Queue
            </Button>
          </Group>
        </Group>
      </Card>

      <Card withBorder padding="md">
        <Text fw={700} size="sm" mb="sm">
          Signed Case Sheets Archive ({caseSheets.length})
        </Text>
        {caseSheets.length === 0 ? (
          <Alert color="blue" variant="light">
            No signed case sheets yet. Complete Step 3 and click Sign &amp; Dispatch.
          </Alert>
        ) : (
          <Table.ScrollContainer minWidth={560}>
            <Table striped highlightOnHover verticalSpacing="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Date / Patient</Table.Th>
                  <Table.Th>Assessment</Table.Th>
                  <Table.Th>Orders</Table.Th>
                  <Table.Th>Export &amp; Share</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {caseSheets.map((cs) => (
                  <Table.Tr key={cs.id}>
                    <Table.Td>
                      <Text fw={700} size="sm">
                        {cs.patient}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {cs.date}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      {cs.allergies.length > 0 && (
                        <Badge color="red" size="xs" mb={4}>
                          Allergy: {cs.allergies.join(", ")}
                        </Badge>
                      )}
                      <Text size="sm">{cs.assessment}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs">
                        {cs.meds.length} Rx · {cs.labs.length} Labs
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Group gap={6} wrap="nowrap">
                        <Button
                          size="xs"
                          variant="light"
                          color="grape"
                          leftSection={<IconFileExport size={14} />}
                          onClick={() => {
                            onConvertSheet(cs);
                          }}
                        >
                          Convert
                        </Button>
                        <Button
                          size="xs"
                          variant="light"
                          leftSection={<IconPrinter size={14} />}
                          onClick={() => onPrintCaseSheet(cs)}
                        >
                          PDF
                        </Button>
                        <Button
                          component="a"
                          href={buildWhatsAppUrl(
                            activePatientPhone,
                            `DocTalk Summary (${clinicName})\nPatient: ${cs.patient}\nAssessment: ${cs.assessment}\nRx: ${cs.meds.join("; ") || "None"}\nPlan: ${cs.plan}\nDoctor: ${doctorName}`,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          size="xs"
                          color="green"
                          variant="light"
                          leftSection={<IconBrandWhatsapp size={14} />}
                        >
                          WhatsApp
                        </Button>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Card>
    </Stack>
  );
}
