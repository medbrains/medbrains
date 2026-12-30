/**
 * Workspace 1: Telehealth Queue, KPIs, Quick Booking, and 1-Click Google Meet Launch.
 */
import {
  Badge,
  Box,
  Button,
  Card,
  Group,
  Modal,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import {
  IconBrandWhatsapp,
  IconPlayerPlay,
  IconPlus,
  IconStethoscope,
  IconVideo,
} from "@tabler/icons-react";
import { useState } from "react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import { provisionLiveGoogleMeetRoom } from "../services/sync.service";
import { useClinicStore } from "../store/clinicStore";

export interface QueueScreenProps {
  isCloudActive?: boolean;
  onRequireAuth?: () => void;
  onOpenEmr: (visitId: string, openVideo?: boolean) => void;
}

/** Telehealth queue workspace with real-time clinic KPIs and quick visit booking. */
export function QueueScreen({ isCloudActive = false, onRequireAuth, onOpenEmr }: QueueScreenProps) {
  const clinic = useClinicStore((s) => s.clinic);
  const visits = useClinicStore((s) => s.visits);
  const caseSheets = useClinicStore((s) => s.caseSheets);
  const pharmacy = useClinicStore((s) => s.pharmacy);
  const labs = useClinicStore((s) => s.labs);
  const beds = useClinicStore((s) => s.beds);
  const callbacks = useClinicStore((s) => s.callbacks);
  const addVisit = useClinicStore((s) => s.addVisit);
  const setVisitStatus = useClinicStore((s) => s.setVisitStatus);
  const setVisitMeetUrl = useClinicStore((s) => s.setVisitMeetUrl);

  const [formOpen, { toggle: toggleForm, close: closeForm }] = useDisclosure(false);
  const [name, setName] = useState("");
  const [ageSex, setAgeSex] = useState("");
  const [phone, setPhone] = useState("");
  const [complaint, setComplaint] = useState("");
  const [allergy, setAllergy] = useState("");

  const occupiedBeds = beds.filter((b) => b.status === "Occupied").length;
  const pendingRx = pharmacy.filter((p) => p.status === "Pending").length;
  const pendingLabs = labs.filter((l) => l.status !== "Reported").length;
  const openCallbacks = callbacks.filter((c) => c.status === "Pending").length;

  /** Creates a new telehealth visit and generates its Google Meet consultation room link. */
  function handleCreateVisit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !complaint.trim()) return;
    const allergies = allergy
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const created = addVisit({
      patient: name.trim(),
      ageSex: ageSex.trim() || "Adult",
      phone: phone.trim() || "—",
      complaint: complaint.trim(),
      allergies,
    });
    setName("");
    setAgeSex("");
    setPhone("");
    setComplaint("");
    setAllergy("");
    closeForm();
    notifications.show({
      title: `Token ${created.token} created`,
      message: isCloudActive
        ? `${created.patient} added · provisioning live Google Meet room...`
        : `${created.patient} added with instant in-screen video room ready.`,
      color: "green",
    });
    if (isCloudActive && clinic.liveConnectedServer) {
      void provisionLiveGoogleMeetRoom(clinic.liveConnectedServer, created).then((room) => {
        if (room) {
          setVisitMeetUrl(created.id, room.meetingUrl, room.consultationId);
          notifications.show({
            title: `Google Meet ready (${created.token})`,
            message: room.meetingUrl,
            color: "blue",
          });
        } else {
          notifications.show({
            title: "In-Screen Video Ready (Cloud Meet Skipped)",
            message:
              "Use In-Screen Video directly or reconnect your cloud session for Google Meet.",
            color: "orange",
          });
        }
      });
    } else if (clinic.liveConnectedServer && !isCloudActive) {
      onRequireAuth?.();
    }
  }

  const kpis = [
    { label: "Today's Visits", value: String(visits.length) },
    { label: "Signed Case Sheets", value: String(caseSheets.length) },
    { label: "Pending Pharmacy Rx", value: String(pendingRx) },
    { label: "Pending Lab Orders", value: String(pendingLabs) },
    { label: "Occupied Beds", value: `${occupiedBeds}/${beds.length}` },
    { label: "Open Callbacks", value: String(openCallbacks) },
  ];

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Box>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            Today's Operations
          </Text>
          <Title order={2}>Telehealth Queue &amp; Appointments</Title>
        </Box>
        <Button leftSection={<IconPlus size={16} />} onClick={toggleForm}>
          New Telehealth Visit
        </Button>
      </Group>

      <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} spacing="sm">
        {kpis.map((k) => (
          <Card key={k.label} withBorder padding="sm">
            <Text size="xs" ff="monospace" c="dimmed" tt="uppercase">
              {k.label}
            </Text>
            <Title order={3} mt={4}>
              {k.value}
            </Title>
          </Card>
        ))}
      </SimpleGrid>

      <Modal
        opened={formOpen}
        onClose={closeForm}
        centered
        size="md"
        title={<Text fw={700}>New Telehealth / OPD Visit</Text>}
      >
        <form onSubmit={handleCreateVisit}>
          <Stack gap="sm">
            <TextInput
              label="Patient Name"
              placeholder="e.g. Karthik R."
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
              required
            />
            <SimpleGrid cols={2} spacing="sm">
              <TextInput
                label="Age / Sex"
                placeholder="32M"
                value={ageSex}
                onChange={(e) => setAgeSex(e.currentTarget.value)}
                required
              />
              <TextInput
                label="Mobile / WhatsApp"
                placeholder="9876543210"
                value={phone}
                onChange={(e) => setPhone(e.currentTarget.value)}
                required
              />
            </SimpleGrid>
            <TextInput
              label="Chief Complaint"
              placeholder="e.g. Toothache 2 days / Fever & cough"
              value={complaint}
              onChange={(e) => setComplaint(e.currentTarget.value)}
              required
            />
            <TextInput
              label="Known Allergies"
              placeholder="Penicillin, Sulfa (leave blank for NKDA)"
              value={allergy}
              onChange={(e) => setAllergy(e.currentTarget.value)}
            />
            <Group justify="flex-end" mt="xs">
              <Button variant="default" onClick={closeForm}>
                Cancel
              </Button>
              <Button type="submit">Create Visit &amp; Prepare Room</Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <Card withBorder padding="sm">
        <Table.ScrollContainer minWidth={720}>
          <Table striped highlightOnHover verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Token / Patient</Table.Th>
                <Table.Th>Allergies</Table.Th>
                <Table.Th>Complaint</Table.Th>
                <Table.Th>Video Room</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th>Action</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visits.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <Stack align="center" py="lg" gap="xs">
                      <Text size="sm" fw={600}>
                        No patients in today&apos;s queue yet
                      </Text>
                      <Text size="xs" c="dimmed">
                        Add a walk-in or telehealth patient to start a video consult and Case Sheet.
                      </Text>
                      <Button size="xs" leftSection={<IconPlus size={14} />} onClick={toggleForm}>
                        + New Telehealth Visit
                      </Button>
                    </Stack>
                  </Table.Td>
                </Table.Tr>
              ) : (
                visits.map((v) => {
                  const joinLink =
                    v.meetUrl ||
                    (v.rtcRoomId
                      ? `https://docta.lk/call/${v.rtcRoomId}`
                      : `https://docta.lk/dr/${clinic.code.toLowerCase()}`);
                  return (
                    <Table.Tr key={v.id}>
                      <Table.Td>
                        <Text fw={700} size="sm">
                          {v.token} · {v.patient} ({v.ageSex})
                        </Text>
                        <Text size="xs" c="dimmed">
                          {v.phone}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        {v.allergies.length > 0 ? (
                          <Group gap={4}>
                            {v.allergies.map((a) => (
                              <Badge key={a} color="red" variant="light" size="sm">
                                {a}
                              </Badge>
                            ))}
                          </Group>
                        ) : (
                          <Badge color="gray" variant="light" size="sm">
                            NKDA
                          </Badge>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{v.complaint}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Group gap={6} wrap="nowrap">
                          <Button
                            size="xs"
                            variant="light"
                            leftSection={<IconVideo size={14} />}
                            onClick={() => {
                              if (v.status === "Waiting") setVisitStatus(v.id, "In Consult");
                              onOpenEmr(v.id, true);
                            }}
                          >
                            Start Call
                          </Button>
                          <Button
                            component="a"
                            href={buildWhatsAppUrl(
                              v.phone,
                              `Hello ${v.patient}, your video consultation at ${clinic.name} (${v.token}) with ${clinic.doctor} is ready. Join here: ${joinLink}`,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            size="xs"
                            color="green"
                            variant="light"
                            leftSection={<IconBrandWhatsapp size={14} />}
                          >
                            Send Link
                          </Button>
                        </Group>
                      </Table.Td>
                      <Table.Td>
                        <Badge
                          color={
                            v.status === "Completed"
                              ? "green"
                              : v.status === "In Consult"
                                ? "grape"
                                : "blue"
                          }
                          variant="dot"
                        >
                          {v.status}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Group gap={6} wrap="nowrap">
                          {v.status === "Waiting" && (
                            <Button
                              size="xs"
                              variant="default"
                              leftSection={<IconPlayerPlay size={14} />}
                              onClick={() => setVisitStatus(v.id, "In Consult")}
                            >
                              Call In
                            </Button>
                          )}
                          <Button
                            size="xs"
                            leftSection={<IconStethoscope size={14} />}
                            onClick={() => {
                              if (v.status === "Waiting") setVisitStatus(v.id, "In Consult");
                              onOpenEmr(v.id);
                            }}
                          >
                            Open EMR
                          </Button>
                        </Group>
                      </Table.Td>
                    </Table.Tr>
                  );
                })
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>
    </Stack>
  );
}
