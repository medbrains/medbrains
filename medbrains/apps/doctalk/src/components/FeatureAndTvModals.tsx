/**
 * Clinic Feature Request wishlist modal and full-screen Waiting-Room Token TV display modal.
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
import { notifications } from "@mantine/notifications";
import { IconBrandWhatsapp, IconBulb, IconDeviceTv, IconThumbUp } from "@tabler/icons-react";
import { useState } from "react";
import { useClinicStore } from "../store/clinicStore";

export interface ModalToggleProps {
  opened: boolean;
  onClose: () => void;
}

const FEATURE_MODULES = [
  "EMR & Case Sheets",
  "Pharmacy & e-Rx",
  "Billing & UPI",
  "Basic IPD",
  "AYUSH / Specialties",
  "WhatsApp & Telehealth",
];

/** Modal letting clinics submit and upvote DocTalk feature requests. */
export function FeatureRequestModal({ opened, onClose }: ModalToggleProps) {
  const featureRequests = useClinicStore((s) => s.featureRequests);
  const addFeatureRequest = useClinicStore((s) => s.addFeatureRequest);
  const upvoteFeature = useClinicStore((s) => s.upvoteFeature);

  const [title, setTitle] = useState("");
  const [area, setArea] = useState("EMR & Case Sheets");
  const [detail, setDetail] = useState("");

  /** Validates and adds a feature idea to the local clinic wishlist. */
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !detail.trim()) return;
    addFeatureRequest({ title: title.trim(), area, detail: detail.trim() });
    setTitle("");
    setDetail("");
    notifications.show({
      title: "Feature request submitted",
      message: "Added to the DocTalk clinic wishlist.",
      color: "green",
    });
  }

  const waHref = `https://wa.me/917200026117?text=${encodeURIComponent(
    `DocTalk Feature Request (${area}): ${title || "New clinic idea"} — ${detail}`,
  )}`; // world-ok: DocTalk product support WhatsApp line

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="lg"
      title={
        <Group gap="xs">
          <IconBulb size={18} />
          <Text fw={700}>Request a New Feature in DocTalk</Text>
        </Group>
      }
    >
      <Stack gap="md">
        <form onSubmit={handleSubmit}>
          <Stack gap="sm">
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
              <TextInput
                label="Feature Idea"
                placeholder="e.g. Thermal 80mm receipt printer"
                value={title}
                onChange={(e) => setTitle(e.currentTarget.value)}
                required
              />
              <Select
                label="Module"
                value={area}
                onChange={(v) => setArea(v ?? "EMR & Case Sheets")}
                data={FEATURE_MODULES}
              />
            </SimpleGrid>
            <TextInput
              label="How would this help your clinic day to day?"
              placeholder="Short note on your workflow..."
              value={detail}
              onChange={(e) => setDetail(e.currentTarget.value)}
              required
            />
            <Group>
              <Button type="submit">Submit Request</Button>
              <Button
                component="a"
                variant="default"
                target="_blank"
                rel="noopener noreferrer"
                leftSection={<IconBrandWhatsapp size={16} />}
                href={waHref}
              >
                Send on WhatsApp
              </Button>
            </Group>
          </Stack>
        </form>

        <Stack gap="xs">
          <Text size="sm" fw={700}>
            Clinic Wishlist
          </Text>
          {featureRequests.map((item) => (
            <Card key={item.id} withBorder padding="sm">
              <Group justify="space-between" wrap="nowrap">
                <Box>
                  <Group gap="xs" mb={4}>
                    <Text fw={600} size="sm">
                      {item.title}
                    </Text>
                    <Badge size="xs" variant="light">
                      {item.area}
                    </Badge>
                  </Group>
                  <Text size="xs" c="dimmed">
                    {item.detail}
                  </Text>
                </Box>
                <Button
                  size="xs"
                  variant="light"
                  leftSection={<IconThumbUp size={14} />}
                  onClick={() => upvoteFeature(item.id)}
                >
                  {item.votes}
                </Button>
              </Group>
            </Card>
          ))}
        </Stack>
      </Stack>
    </Modal>
  );
}

/** Full-screen waiting-room token display modal driven by the live clinic queue. */
export function TokenTvModal({ opened, onClose }: ModalToggleProps) {
  const clinic = useClinicStore((s) => s.clinic);
  const visits = useClinicStore((s) => s.visits);
  const waiting = visits.filter((v) => v.status !== "Completed");
  const current = waiting[0] ?? visits[0];
  const upNext = waiting.slice(1, 4);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      fullScreen
      withCloseButton
      title={
        <Group gap="xs">
          <IconDeviceTv size={18} />
          <Text fw={700}>Waiting-Room Token Display</Text>
        </Group>
      }
    >
      <Stack align="center" justify="center" mih="75vh" gap="lg" ta="center">
        <Badge size="lg" color="green" variant="dot">
          LIVE QUEUE · {clinic.name.toUpperCase()}
        </Badge>
        <Title order={1} fz={{ base: 42, sm: 68 }}>
          {current ? `TOKEN ${current.token} · ${current.patient}` : "NO WAITING TOKENS"}
        </Title>
        <Text size="xl" c="dimmed">
          {clinic.doctor} · OPD {clinic.opdMorning}
        </Text>
        <Card withBorder padding="md" radius="md" maw={720} w="100%">
          <Text size="xs" ff="monospace" fw={700} c="dimmed" mb="xs">
            UP NEXT
          </Text>
          <Group justify="center" gap="md">
            {upNext.length > 0 ? (
              upNext.map((v) => (
                <Badge key={v.id} size="lg" variant="light">
                  {v.token} {v.patient}
                </Badge>
              ))
            ) : (
              <Text size="sm" c="dimmed">
                Queue clear
              </Text>
            )}
          </Group>
        </Card>
        <Button size="md" variant="default" onClick={onClose}>
          Exit Token Display
        </Button>
      </Stack>
    </Modal>
  );
}
