/**
 * Workspace 6: Callbacks, Follow-Up Recalls & Marketing Calls CRM.
 */
import {
  Badge,
  Box,
  Button,
  Card,
  Group,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconBrandWhatsapp, IconCalendarPlus, IconPhoneCall, IconPlus } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import { useClinicStore } from "../store/clinicStore";

/** Workspace 6: Callbacks, Follow-Up Recalls & Marketing Calls CRM. */
export function CallbacksScreen({ onBookedVisit }: { onBookedVisit: () => void }) {
  const clinicName = useClinicStore((s) => s.clinic.name);
  const callbacks = useClinicStore((s) => s.callbacks);
  const addCallback = useClinicStore((s) => s.addCallback);
  const markCallbackCalled = useClinicStore((s) => s.markCallbackCalled);
  const promoteCallbackToVisit = useClinicStore((s) => s.promoteCallbackToVisit);

  const [filter, setFilter] = useState("All");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [type, setType] = useState<"Callback" | "Follow-Up" | "Marketing">("Callback");
  const [reason, setReason] = useState("");
  const [due, setDue] = useState("Today 4:00 PM");

  const visible = useMemo(
    () => (filter === "All" ? callbacks : callbacks.filter((c) => c.type === filter)),
    [callbacks, filter],
  );

  /** Saves a new callback or recall entry to the clinic outreach list. */
  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !phone.trim() || !reason.trim()) return;
    addCallback({
      name: name.trim(),
      phone: phone.trim(),
      type,
      reason: reason.trim(),
      due: due.trim(),
    });
    setName("");
    setPhone("");
    setReason("");
  }

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Box>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            Patient Outreach &amp; Front Desk CRM
          </Text>
          <Title order={2}>Callbacks, Follow-Up Recalls &amp; Marketing</Title>
        </Box>
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          data={["All", "Callback", "Follow-Up", "Marketing"]}
        />
      </Group>

      <Card withBorder padding="md">
        <form onSubmit={handleAdd}>
          <SimpleGrid cols={{ base: 1, sm: 2, md: 6 }} spacing="sm" style={{ alignItems: "end" }}>
            <TextInput
              label="Patient / Lead"
              placeholder="Suresh V."
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              required
            />
            <TextInput
              label="Mobile"
              placeholder="9876507788"
              value={phone}
              onChange={(e) => setPhone(e.currentTarget.value)}
              required
            />
            <Select
              label="Call Type"
              value={type}
              onChange={(v) => setType((v as "Callback" | "Follow-Up" | "Marketing") ?? "Callback")}
              data={["Callback", "Follow-Up", "Marketing"]}
            />
            <TextInput
              label="Reason / Campaign"
              placeholder="Diabetic camp invite"
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
              required
            />
            <TextInput
              label="Scheduled For"
              value={due}
              onChange={(e) => setDue(e.currentTarget.value)}
              required
            />
            <Button type="submit" leftSection={<IconPlus size={14} />}>
              Add Lead
            </Button>
          </SimpleGrid>
        </form>
      </Card>

      <Card withBorder padding="sm">
        <Table.ScrollContainer minWidth={720}>
          <Table striped highlightOnHover verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Patient / Mobile</Table.Th>
                <Table.Th>Type</Table.Th>
                <Table.Th>Reason</Table.Th>
                <Table.Th>Due</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th>Actions</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visible.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      No callbacks or follow-ups yet. Add a patient lead above or set a follow-up
                      when signing a Case Sheet.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ) : (
                visible.map((c) => (
                  <Table.Tr key={c.id}>
                    <Table.Td>
                      <Text fw={700} size="sm">
                        {c.name}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {c.phone}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Badge variant="light">{c.type}</Badge>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{c.reason}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" ff="monospace">
                        {c.due}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Badge
                        color={
                          c.status === "Booked"
                            ? "green"
                            : c.status === "Called"
                              ? "blue"
                              : "orange"
                        }
                        variant="dot"
                      >
                        {c.status}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Group gap="xs">
                        <Button
                          component="a"
                          href={buildWhatsAppUrl(
                            c.phone,
                            `Hello ${c.name}, reminder from ${clinicName}: ${c.reason} (${c.due}). Reply to confirm or reschedule.`,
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
                        {c.status === "Pending" && (
                          <Button
                            size="xs"
                            variant="default"
                            leftSection={<IconPhoneCall size={14} />}
                            onClick={() => markCallbackCalled(c.id)}
                          >
                            Called
                          </Button>
                        )}
                        {c.status !== "Booked" && (
                          <Button
                            size="xs"
                            leftSection={<IconCalendarPlus size={14} />}
                            onClick={() => {
                              promoteCallbackToVisit(c.id);
                              notifications.show({
                                title: "Promoted to Queue",
                                message: `${c.name} added to today's telehealth queue.`,
                                color: "green",
                              });
                              onBookedVisit();
                            }}
                          >
                            Book Visit
                          </Button>
                        )}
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
