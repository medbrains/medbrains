/**
 * Workspaces 3 and 4: Pharmacy Dispensing & e-Rx Queue and Lab Order Management.
 */
import {
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Card,
  Group,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconCheck, IconFlask, IconPill, IconPrinter } from "@tabler/icons-react";
import { useState } from "react";
import { COUNTRY_PACKS } from "../data/packs";
import { useClinicStore } from "../store/clinicStore";
import type { PharmacyOrder } from "../store/clinicTypes";

/** Workspace 3: Pharmacy & e-Rx Queue (MedBrains HMS pattern). */
export function PharmacyScreen({ onPrintRx }: { onPrintRx: (rx: PharmacyOrder) => void }) {
  const clinic = useClinicStore((s) => s.clinic);
  const pharmacy = useClinicStore((s) => s.pharmacy);
  const dispensePharmacy = useClinicStore((s) => s.dispensePharmacy);
  const sym = COUNTRY_PACKS[clinic.country].symbol;

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Box>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            Powered by MedBrains HMS Pharmacy Pattern
          </Text>
          <Title order={2}>Pharmacy Dispensing &amp; e-Rx Queue</Title>
        </Box>
        <Button
          component="a"
          href="https://www.medbrains.in?utm_source=doctalk&utm_medium=app&utm_campaign=pharmacy_header"
          target="_blank"
          rel="noopener noreferrer"
          variant="default"
          size="xs"
        >
          Full FEFO Stock &amp; Sch H1/X on medbrains.in →
        </Button>
      </Group>

      <Alert color="blue" variant="light" icon={<IconPill size={16} />}>
        Every e-Rx displays recorded patient allergies, WHO INN generic / AYUSH formulation, and
        estimated catalog total. Need full batch/expiry FEFO stock and Schedule H1/X registers?{" "}
        <Anchor
          href="https://www.medbrains.in?utm_source=doctalk&utm_medium=app&utm_campaign=pharmacy_alert"
          target="_blank"
          rel="noopener noreferrer"
          fw={700}
        >
          Upgrade to MedBrains HMS →
        </Anchor>
      </Alert>

      <Card withBorder padding="sm">
        <Table.ScrollContainer minWidth={700}>
          <Table striped highlightOnHover verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Rx / Patient</Table.Th>
                <Table.Th>Allergies</Table.Th>
                <Table.Th>Medicines</Table.Th>
                <Table.Th>Est. Total</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th>Action</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {pharmacy.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      No prescriptions queued yet. Sign a Case Sheet in Workspace 2 (EMR) to send
                      e-Rx orders here automatically.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ) : (
                pharmacy.map((rx) => (
                  <Table.Tr key={rx.id}>
                    <Table.Td>
                      <Text fw={700} size="sm">
                        {rx.id} · {rx.patient}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      {rx.allergies.length > 0 ? (
                        <Badge color="red" variant="light">
                          {rx.allergies.join(", ")}
                        </Badge>
                      ) : (
                        <Badge color="gray" variant="light">
                          NKDA
                        </Badge>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{rx.meds.join("; ")}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text fw={700} ff="monospace">
                        {sym}
                        {rx.total}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Badge color={rx.status === "Dispensed" ? "green" : "orange"} variant="dot">
                        {rx.status}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Group gap="xs">
                        {rx.status !== "Dispensed" && (
                          <Button
                            size="xs"
                            leftSection={<IconCheck size={14} />}
                            onClick={() => dispensePharmacy(rx.id)}
                          >
                            Dispense
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="light"
                          leftSection={<IconPrinter size={14} />}
                          onClick={() => onPrintRx(rx)}
                        >
                          Slip
                        </Button>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>
    </Stack>
  );
}

/** Workspace 4: Lab Order Management (`Ordered -> Collected -> Reported`). */
export function LabsScreen() {
  const labs = useClinicStore((s) => s.labs);
  const advanceLabOrder = useClinicStore((s) => s.advanceLabOrder);
  const [notes, setNotes] = useState<Record<string, string>>({});

  return (
    <Stack gap="md">
      <Box>
        <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
          Diagnostics Queue
        </Text>
        <Title order={2}>Lab Order Management</Title>
      </Box>
      <Card withBorder padding="sm">
        <Table.ScrollContainer minWidth={680}>
          <Table striped highlightOnHover verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Order / Patient</Table.Th>
                <Table.Th>Tests</Table.Th>
                <Table.Th>Result / Note</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th>Action</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {labs.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={5}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      No lab orders pending. Add lab tests in Workspace 2 (EMR) to track sample
                      collection and reports here.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ) : (
                labs.map((lab) => (
                  <Table.Tr key={lab.id}>
                    <Table.Td>
                      <Text fw={700} size="sm">
                        {lab.id} · {lab.patient}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{lab.tests.join(", ")}</Text>
                    </Table.Td>
                    <Table.Td>
                      {lab.status === "Reported" ? (
                        <Text size="sm">{lab.resultNote}</Text>
                      ) : (
                        <TextInput
                          size="xs"
                          placeholder={lab.resultNote}
                          value={notes[lab.id] ?? ""}
                          onChange={(e) => setNotes({ ...notes, [lab.id]: e.currentTarget.value })}
                        />
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Badge
                        color={
                          lab.status === "Reported"
                            ? "green"
                            : lab.status === "Collected"
                              ? "blue"
                              : "orange"
                        }
                        variant="dot"
                      >
                        {lab.status}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      {lab.status !== "Reported" && (
                        <Button
                          size="xs"
                          leftSection={<IconFlask size={14} />}
                          onClick={() => advanceLabOrder(lab.id, notes[lab.id] || undefined)}
                        >
                          {lab.status === "Ordered" ? "Mark Collected" : "Publish Report"}
                        </Button>
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>
    </Stack>
  );
}
