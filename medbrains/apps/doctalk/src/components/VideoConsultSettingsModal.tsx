/**
 * Telehealth, captions, and BYO video provider settings modal for VideoConsultPane.
 */
import {
  Button,
  Group,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import type { TelehealthSettings } from "../store/clinicTypes";

export interface VideoConsultSettingsModalProps {
  opened: boolean;
  onClose: () => void;
  tele: TelehealthSettings;
  patchTele: (patch: Partial<TelehealthSettings>) => void;
  providerLabel: string;
  byoDraftUrl: string;
  setByoDraftUrl: (v: string) => void;
  visitId: string;
  setVisitMeetUrl: (visitId: string, url: string) => void;
  isRealVideoMeetingUrl: (url: string) => boolean;
}

/** Modal for configuring video provider, captions, auto-recording, and BYO room URLs. */
export function VideoConsultSettingsModal({
  opened,
  onClose,
  tele,
  patchTele,
  providerLabel,
  byoDraftUrl,
  setByoDraftUrl,
  visitId,
  setVisitMeetUrl,
  isRealVideoMeetingUrl,
}: VideoConsultSettingsModalProps) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="lg"
      title={<Text fw={700}>Telehealth, Captions &amp; BYO Provider Settings</Text>}
    >
      <Stack gap="sm">
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <Select
            label="Video Provider (Managed or BYO)"
            value={tele.videoProvider}
            onChange={(v) =>
              patchTele({
                videoProvider: (v as TelehealthSettings["videoProvider"]) ?? "doctalk_meet",
              })
            }
            data={[
              { value: "doctalk_meet", label: "DocTalk Managed Google Meet" },
              { value: "byo_google_meet", label: "Bring Your Own Google Meet" },
              { value: "byo_teams", label: "Bring Your Own Microsoft Teams" },
              { value: "byo_zoom", label: "Bring Your Own Zoom" },
            ]}
          />
          <Select
            label="Room Access Policy"
            value={tele.meetAccessType}
            onChange={(v) => patchTele({ meetAccessType: (v as "OPEN" | "TRUSTED") ?? "OPEN" })}
            data={[
              { value: "OPEN", label: "OPEN — Patient joins directly" },
              { value: "TRUSTED", label: "TRUSTED — Waiting room" },
            ]}
          />
          <Select
            label="Window Layout"
            value={tele.meetOpenStyle}
            onChange={(v) => patchTele({ meetOpenStyle: (v as "docked" | "tab") ?? "docked" })}
            data={[
              { value: "docked", label: "Docked Right (Beside EMR)" },
              { value: "tab", label: "Open in New Tab" },
            ]}
          />
          <NumberInput
            label="Consult Duration (min)"
            value={tele.defaultDurationMins}
            onChange={(v) => patchTele({ defaultDurationMins: Number(v) || 15 })}
            min={5}
            max={90}
            step={5}
          />
          <Select
            label="Spoken / Caption Language"
            value={tele.captionLang}
            onChange={(v) => patchTele({ captionLang: v ?? "en-IN" })} // world-ok: default caption locale fallback
            data={[
              { value: "en-IN", label: "English (India)" },
              { value: "ta-IN", label: "Tamil (தமிழ்)" },
              { value: "hi-IN", label: "Hindi (हिन्दी)" },
              { value: "ml-IN", label: "Malayalam (മലയാളം)" },
              { value: "te-IN", label: "Telugu (తెలుగు)" },
              { value: "kn-IN", label: "Kannada (ಕನ್ನಡ)" },
              { value: "si-LK", label: "Sinhala (සිංහල)" },
            ]}
          />
          <Select
            label="Live Translated Captions"
            value={tele.translatedCaptionsLang}
            onChange={(v) => patchTele({ translatedCaptionsLang: v ?? "off" })}
            data={[
              { value: "off", label: "Off (Original language)" },
              { value: "en", label: "Translate to English" },
              { value: "ta", label: "Translate to Tamil" },
              { value: "hi", label: "Translate to Hindi" },
              { value: "si", label: "Translate to Sinhala" },
              { value: "ar", label: "Translate to Arabic" },
            ]}
          />
        </SimpleGrid>

        {tele.videoProvider !== "doctalk_meet" && (
          <Group gap="xs" align="flex-end">
            <TextInput
              flex={1}
              label={`Your ${providerLabel} Room URL`}
              placeholder="https://teams.microsoft.com/l/meetup-join/... or https://meet.google.com/..."
              value={byoDraftUrl}
              onChange={(e) => setByoDraftUrl(e.currentTarget.value)}
            />
            <Button
              variant="light"
              onClick={() => {
                const trimmed = byoDraftUrl.trim();
                if (!isRealVideoMeetingUrl(trimmed)) return;
                setVisitMeetUrl(visitId, trimmed);
                patchTele({ byoMeetingUrl: trimmed });
                notifications.show({
                  title: `${providerLabel} Link Saved`,
                  message: "Ready to launch and share on WhatsApp.",
                  color: "green",
                });
              }}
            >
              Save Link
            </Button>
          </Group>
        )}

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs" mt="xs">
          <Switch
            label="Auto Captions"
            checked={tele.autoCaptions}
            onChange={(e) => patchTele({ autoCaptions: e.currentTarget.checked })}
          />
          <Switch
            label="Cloud Auto-Recording (Meet / Teams)"
            checked={tele.meetAutoRecording}
            onChange={(e) => patchTele({ meetAutoRecording: e.currentTarget.checked })}
          />
          <Switch
            label="Cloud Auto-Transcription"
            checked={tele.meetAutoTranscription}
            onChange={(e) => patchTele({ meetAutoTranscription: e.currentTarget.checked })}
          />
          <Switch
            label="Smart Notes (Gemini / Copilot)"
            checked={tele.meetSmartNotes}
            onChange={(e) => patchTele({ meetSmartNotes: e.currentTarget.checked })}
          />
          <Switch
            label="Auto-record & save on close (all plans)"
            checked={tele.autoStartVoiceAws}
            onChange={(e) => patchTele({ autoStartVoiceAws: e.currentTarget.checked })}
          />
          <Switch
            label="Auto-open WhatsApp patient invite"
            checked={tele.autoOpenWhatsAppInvite}
            onChange={(e) => patchTele({ autoOpenWhatsAppInvite: e.currentTarget.checked })}
          />
        </SimpleGrid>

        <Group justify="flex-end" mt="sm">
          <Button onClick={onClose}>Done</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
