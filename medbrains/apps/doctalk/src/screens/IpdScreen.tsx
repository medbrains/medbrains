/**
 * Workspace 5: Basic IPD / Day-Care 6-Bed Board.
 */
import {
  Badge,
  Box,
  Button,
  Card,
  Group,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconBed, IconPlus, IconPrinter } from "@tabler/icons-react";
import { useState } from "react";
import { useClinicStore } from "../store/clinicStore";
import type { BedSlot } from "../store/clinicTypes";

/** Workspace 5: Basic IPD / Day-Care 6-Bed Board. */
export function IpdScreen({ onPrintDischarge }: { onPrintDischarge: (bed: BedSlot) => void }) {
  const beds = useClinicStore((s) => s.beds);
  const admitBed = useClinicStore((s) => s.admitBed);
  const addBedNote = useClinicStore((s) => s.addBedNote);
  const dischargeBed = useClinicStore((s) => s.dischargeBed);
  const markBedAvailable = useClinicStore((s) => s.markBedAvailable);

  const [admitOpen, { toggle: toggleAdmit, close: closeAdmit }] = useDisclosure(false);
  const availableBeds = beds.filter((b) => b.status === "Available");
  const [bedId, setBedId] = useState<string | null>(availableBeds[0]?.id ?? null);
  const [patient, setPatient] = useState("");
  const [dx, setDx] = useState("");
  const [allergy, setAllergy] = useState("");
  const [note, setNote] = useState("");
  const [progressDraft, setProgressDraft] = useState<Record<string, string>>({});

  /** Admits a patient to the selected day-care or ward bed. */
  function handleAdmit(e: React.FormEvent) {
    e.preventDefault();
    const targetBed = bedId ?? availableBeds[0]?.id;
    if (!targetBed || !patient.trim() || !dx.trim()) return;
    admitBed(
      targetBed,
      patient.trim(),
      dx.trim(),
      allergy
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      note.trim() || "Admitted for observation",
    );
    setPatient("");
    setDx("");
    setAllergy("");
    setNote("");
    closeAdmit();
    notifications.show({
      title: "Patient admitted",
      message: `Assigned to ${targetBed}`,
      color: "green",
    });
  }

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Box>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            Observation &amp; Short-Stay Ward
          </Text>
          <Title order={2}>Basic IPD / Day-Care Bed Board</Title>
        </Box>
        <Group>
          <Button
            leftSection={<IconPlus size={16} />}
            onClick={toggleAdmit}
            disabled={availableBeds.length === 0}
          >
            Admit Patient to Bed
          </Button>
          <Button
            component="a"
            href="https://www.medbrains.in?utm_source=doctalk&utm_medium=app&utm_campaign=ipd"
            target="_blank"
            rel="noopener noreferrer"
            variant="default"
            size="sm"
          >
            Full ICU / OT / MAR on medbrains.in →
          </Button>
        </Group>
      </Group>

      <Modal
        opened={admitOpen}
        onClose={closeAdmit}
        centered
        size="md"
        title={<Text fw={700}>Admit Patient to Day-Care / Ward Bed</Text>}
      >
        <form onSubmit={handleAdmit}>
          <Stack gap="sm">
            <Select
              label="Available Bed"
              value={bedId ?? availableBeds[0]?.id ?? null}
              onChange={setBedId}
              data={availableBeds.map((b) => ({ value: b.id, label: `${b.id} · ${b.label}` }))}
            />
            <TextInput
              label="Patient Name & Age/Sex"
              placeholder="Karthik R. (42M)"
              value={patient}
              onChange={(e) => setPatient(e.currentTarget.value)}
              required
            />
            <TextInput
              label="Admission Reason"
              placeholder="Acute gastroenteritis / IV hydration"
              value={dx}
              onChange={(e) => setDx(e.currentTarget.value)}
              required
            />
            <TextInput
              label="Allergies"
              placeholder="blank = NKDA"
              value={allergy}
              onChange={(e) => setAllergy(e.currentTarget.value)}
            />
            <TextInput
              label="Initial Vitals / Note"
              placeholder="BP 118/76 · IV RL 500mL"
              value={note}
              onChange={(e) => setNote(e.currentTarget.value)}
              required
            />
            <Group justify="flex-end" mt="xs">
              <Button variant="default" onClick={closeAdmit}>
                Cancel
              </Button>
              <Button type="submit">Confirm Admission</Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="md">
        {beds.map((bed) => (
          <Card key={bed.id} withBorder padding="md">
            <Group justify="space-between" mb="xs">
              <Group gap="xs">
                <IconBed size={18} />
                <Text fw={700}>
                  {bed.id} · {bed.label}
                </Text>
              </Group>
              <Badge
                color={
                  bed.status === "Occupied"
                    ? "blue"
                    : bed.status === "Available"
                      ? "green"
                      : "yellow"
                }
              >
                {bed.status}
              </Badge>
            </Group>

            {bed.status === "Occupied" ? (
              <Stack gap="xs">
                <Text fw={700}>{bed.patient}</Text>
                <Text size="sm" c="dimmed">
                  {bed.diagnosis} · Admitted {bed.admittedAt}
                </Text>
                {bed.allergies.length > 0 && (
                  <Badge color="red" variant="light" w="fit-content">
                    Allergy: {bed.allergies.join(", ")}
                  </Badge>
                )}
                <Stack gap={4}>
                  {bed.notes.slice(-3).map((n) => (
                    <Text key={`${bed.id}-${n}`} size="xs" c="dimmed">
                      • {n}
                    </Text>
                  ))}
                </Stack>
                <Group gap="xs">
                  <TextInput
                    flex={1}
                    size="xs"
                    placeholder="Add vitals / progress note..."
                    value={progressDraft[bed.id] ?? ""}
                    onChange={(e) =>
                      setProgressDraft({ ...progressDraft, [bed.id]: e.currentTarget.value })
                    }
                  />
                  <Button
                    size="xs"
                    variant="default"
                    onClick={() => {
                      const txt = progressDraft[bed.id]?.trim();
                      if (!txt) return;
                      addBedNote(bed.id, txt);
                      setProgressDraft({ ...progressDraft, [bed.id]: "" });
                    }}
                  >
                    + Note
                  </Button>
                </Group>
                <Group gap="xs" mt={4}>
                  <Button
                    size="xs"
                    variant="light"
                    leftSection={<IconPrinter size={14} />}
                    onClick={() => onPrintDischarge(bed)}
                  >
                    Discharge Summary
                  </Button>
                  <Button
                    size="xs"
                    color="red"
                    variant="light"
                    onClick={() => {
                      onPrintDischarge(bed);
                      dischargeBed(bed.id);
                    }}
                  >
                    Discharge Bed
                  </Button>
                </Group>
              </Stack>
            ) : bed.status === "Cleaning" ? (
              <Stack gap="sm">
                <Text size="sm" c="dimmed">
                  Bed undergoing housekeeping / sanitization.
                </Text>
                <Button
                  size="xs"
                  variant="light"
                  color="green"
                  onClick={() => markBedAvailable(bed.id)}
                >
                  Mark Available
                </Button>
              </Stack>
            ) : (
              <Text size="sm" c="dimmed">
                Ready for observation or day-care admission.
              </Text>
            )}
          </Card>
        ))}
      </SimpleGrid>
    </Stack>
  );
}
