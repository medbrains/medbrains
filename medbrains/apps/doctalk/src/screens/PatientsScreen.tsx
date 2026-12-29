/**
 * Workspace 8: Patient Directory & Longitudinal Clinical History Search.
 */
import {
  Badge,
  Box,
  Button,
  Card,
  Group,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useClinicStore } from "../store/clinicStore";

/** Workspace 8: Patient Directory & Longitudinal Clinical History Search. */
export function PatientsScreen() {
  const visits = useClinicStore((s) => s.visits);
  const caseSheets = useClinicStore((s) => s.caseSheets);
  const [query, setQuery] = useState("");
  const [selectedName, setSelectedName] = useState<string>(visits[0]?.patient ?? "");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return visits;
    return visits.filter(
      (v) =>
        v.patient.toLowerCase().includes(q) ||
        v.phone.toLowerCase().includes(q) ||
        v.allergies.some((a) => a.toLowerCase().includes(q)),
    );
  }, [visits, query]);

  const effectiveSelected = visits.some((v) => v.patient === selectedName)
    ? selectedName
    : (visits[0]?.patient ?? "");
  const patientVisits = effectiveSelected
    ? visits.filter((v) => v.patient === effectiveSelected)
    : [];
  const patientSheets = effectiveSelected
    ? caseSheets.filter((cs) => cs.patient.startsWith(effectiveSelected))
    : [];

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Box>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            Longitudinal Clinic EMR
          </Text>
          <Title order={2}>Patient Directory &amp; History Search</Title>
        </Box>
        <TextInput
          w={{ base: "100%", sm: 340 }}
          leftSection={<IconSearch size={16} />}
          placeholder="Search patient name, mobile, or allergy..."
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </Group>

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md" style={{ alignItems: "start" }}>
        <Card withBorder padding="sm">
          <Table striped highlightOnHover verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Patient / Mobile</Table.Th>
                <Table.Th>Allergies</Table.Th>
                <Table.Th>Action</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {filtered.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={3}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      No patient records yet. Create a visit in Workspace 1 (Queue) to start
                      building patient timelines.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ) : (
                filtered.map((v) => (
                  <Table.Tr key={v.id}>
                    <Table.Td>
                      <Text fw={700} size="sm">
                        {v.patient} ({v.ageSex})
                      </Text>
                      <Text size="xs" c="dimmed">
                        {v.phone}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      {v.allergies.length > 0 ? (
                        <Badge color="red" variant="light">
                          {v.allergies.join(", ")}
                        </Badge>
                      ) : (
                        <Badge color="gray" variant="light">
                          NKDA
                        </Badge>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Button
                        size="xs"
                        variant={effectiveSelected === v.patient ? "filled" : "light"}
                        onClick={() => setSelectedName(v.patient)}
                      >
                        Timeline
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                ))
              )}
            </Table.Tbody>
          </Table>
        </Card>

        <Card withBorder padding="md">
          <Title order={4} mb="xs">
            Longitudinal Timeline — {effectiveSelected || "Select a patient"}
          </Title>
          <Stack gap="sm">
            {patientVisits.length === 0 && patientSheets.length === 0 && (
              <Text size="sm" c="dimmed">
                Select a patient on the left to view their visit history and signed Case Sheets.
              </Text>
            )}
            {patientVisits.map((v) => (
              <Card key={v.id} withBorder padding="sm">
                <Group justify="space-between">
                  <Text fw={700} size="sm">
                    Visit {v.token} · {v.complaint}
                  </Text>
                  <Badge size="xs">{v.status}</Badge>
                </Group>
                <Text size="xs" c="dimmed" mt={4}>
                  Video Room: {v.meetUrl}
                </Text>
              </Card>
            ))}
            {patientSheets.map((cs) => (
              <Card key={cs.id} withBorder padding="sm">
                <Text fw={700} size="sm">
                  Signed Case Sheet · {cs.date}
                </Text>
                <Text size="xs" mt={4}>
                  {cs.assessment}
                </Text>
                <Text size="xs" c="dimmed" mt={2}>
                  Vitals: {cs.vitals}
                </Text>
                <Text size="xs" c="dimmed" mt={2}>
                  Rx: {cs.meds.join("; ") || "None"}
                </Text>
              </Card>
            ))}
          </Stack>
        </Card>
      </SimpleGrid>
    </Stack>
  );
}
