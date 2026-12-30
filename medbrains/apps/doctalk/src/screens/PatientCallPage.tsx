/**
 * Zero-login public patient video call room (/call/<roomId>) for Mode 3 Native DocTalk WebRTC.
 * Patients open their WhatsApp link on any mobile browser and join with 1 tap.
 */
import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Container,
  Group,
  Image,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconLock, IconVideo } from "@tabler/icons-react";
import { useState } from "react";
import { NativeWebRtcCall } from "../components/NativeWebRtcCall";
import { isValidRoomId } from "../services/webrtc.service";

/** Public patient-facing WebRTC room join screen (no login or app install needed). */
export function PatientCallPage() {
  const pathParts =
    typeof window !== "undefined" ? window.location.pathname.split("/").filter(Boolean) : [];
  const roomId = pathParts[1] || "doctalk-room";
  const roomValid = isValidRoomId(roomId);
  const qs = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const clinicName = qs?.get("clinic") || "DocTalk Clinic";
  const doctorName = qs?.get("doctor") || "Attending Doctor";
  const serverBase = qs?.get("server") || "https://api.docta.lk";

  const [patientName, setPatientName] = useState(qs?.get("patient") || "");
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [joined, setJoined] = useState(false);

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <Image src="/icon.png" alt="DocTalk icon" w={28} h={28} radius="xs" />
            <Text fw={800} size="lg">
              DocTalk Telehealth
            </Text>
          </Group>
          <Badge color="green" variant="light" leftSection={<IconLock size={12} />}>
            Encrypted P2P · No App Needed
          </Badge>
        </Group>

        <Card withBorder padding="lg" radius="md">
          <Stack gap="md">
            <Box>
              <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
                Video Consultation Room
              </Text>
              <Title order={3}>{clinicName}</Title>
              <Text size="sm" c="dimmed">
                with {doctorName}
              </Text>
            </Box>

            {!roomValid ? (
              <Alert color="red" variant="light">
                This video call link is invalid. Please ask your clinic to send a new WhatsApp call
                link.
              </Alert>
            ) : !joined ? (
              <Stack gap="sm">
                <TextInput
                  label="Your Name"
                  placeholder="Enter patient name"
                  value={patientName}
                  onChange={(e) => setPatientName(e.currentTarget.value)}
                />
                <Group gap="lg">
                  <Switch
                    label="Start with Camera On"
                    checked={camOn}
                    onChange={(e) => setCamOn(e.currentTarget.checked)}
                  />
                  <Switch
                    label="Start with Mic On"
                    checked={micOn}
                    onChange={(e) => setMicOn(e.currentTarget.checked)}
                  />
                </Group>
                <Button
                  size="md"
                  leftSection={<IconVideo size={18} />}
                  onClick={() => setJoined(true)}
                >
                  Join Doctor's Video Call
                </Button>
              </Stack>
            ) : (
              <NativeWebRtcCall
                serverBase={serverBase}
                roomId={roomId}
                participantRole="patient"
                displayName={patientName.trim() || "Patient"}
                startWithCameraOn={camOn}
                startWithMicOn={micOn}
                onEndCall={() => setJoined(false)}
              />
            )}
          </Stack>
        </Card>
      </Stack>
    </Container>
  );
}
