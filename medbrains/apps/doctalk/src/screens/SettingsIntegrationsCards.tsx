/**
 * Integration, OPD schedule, telehealth, backup/restore, and EasyBook embed cards
 * for DocTalk Hospital Settings (Workspace 10).
 */
import {
  Alert,
  Anchor,
  Box,
  Button,
  Card,
  Code,
  CopyButton,
  FileButton,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconCopy, IconDeviceTv, IconDownload, IconUpload } from "@tabler/icons-react";
import { useClinicStore } from "../store/clinicStore";
import type { TelehealthSettings } from "../store/clinicTypes";

export interface SettingsIntegrationsCardsProps {
  clinicCode: string;
  opdMorning: string;
  setOpdMorning: (v: string) => void;
  opdEvening: string;
  setOpdEvening: (v: string) => void;
  slotMinutes: number | string;
  setSlotMinutes: (v: number | string) => void;
  maxWalkins: number | string;
  setMaxWalkins: (v: number | string) => void;
  tele: TelehealthSettings;
  setTele: (next: TelehealthSettings) => void;
  meetAddonManifest: string;
  embedSnippet: string;
  onOpenTokenTv: () => void;
  restoreBackup: (raw: string) => boolean;
}

/** Renders schedule, telehealth defaults, backup/restore, and website embed cards. */
export function SettingsIntegrationsCards({
  clinicCode,
  opdMorning,
  setOpdMorning,
  opdEvening,
  setOpdEvening,
  slotMinutes,
  setSlotMinutes,
  maxWalkins,
  setMaxWalkins,
  tele,
  setTele,
  meetAddonManifest,
  embedSnippet,
  onOpenTokenTv,
  restoreBackup,
}: SettingsIntegrationsCardsProps) {
  return (
    <>
      <Card withBorder padding="md">
        <Group justify="space-between" mb="sm" wrap="wrap">
          <Title order={4}>OPD Slot Schedule &amp; Waiting-Room Token Display</Title>
          <Button variant="light" leftSection={<IconDeviceTv size={16} />} onClick={onOpenTokenTv}>
            Launch Waiting-Room Token Display
          </Button>
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="sm">
          <TextInput
            label="Morning OPD"
            value={opdMorning}
            onChange={(e) => setOpdMorning(e.currentTarget.value)}
          />
          <TextInput
            label="Evening OPD"
            value={opdEvening}
            onChange={(e) => setOpdEvening(e.currentTarget.value)}
          />
          <NumberInput
            label="Slot Duration (min)"
            value={slotMinutes}
            onChange={setSlotMinutes}
            min={5}
            max={60}
          />
          <NumberInput
            label="Max Walk-ins / Session"
            value={maxWalkins}
            onChange={setMaxWalkins}
            min={1}
            max={200}
          />
        </SimpleGrid>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="sm">
          <Title order={4}>Telehealth, Google Meet, BYO Teams/Zoom &amp; Captions Defaults</Title>
          <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="sm">
            <Select
              label="Video Provider (Managed or BYO)"
              value={tele.videoProvider}
              onChange={(v) =>
                setTele({
                  ...tele,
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
              label="Default Video Consult Engine"
              value={tele.defaultMode}
              onChange={(v) =>
                setTele({
                  ...tele,
                  defaultMode: (v as TelehealthSettings["defaultMode"]) ?? "google_meet",
                })
              }
              data={[
                { value: "google_meet", label: "Google Meet / BYO Teams / Zoom" },
                { value: "native_webrtc", label: "In-Screen Native WebRTC (docta.lk)" },
                { value: "meet_addon", label: "DocTalk Inside Google Meet Add-on" },
              ]}
            />
            <Select
              label="Room Access Policy"
              value={tele.meetAccessType}
              onChange={(v) =>
                setTele({ ...tele, meetAccessType: (v as "OPEN" | "TRUSTED") ?? "OPEN" })
              }
              data={[
                { value: "OPEN", label: "OPEN (No patient login)" },
                { value: "TRUSTED", label: "TRUSTED (Waiting room)" },
              ]}
            />
            <Select
              label="Live Translated Captions"
              value={tele.translatedCaptionsLang}
              onChange={(v) => setTele({ ...tele, translatedCaptionsLang: v ?? "off" })}
              data={[
                { value: "off", label: "Off (Original language)" },
                { value: "en", label: "English" },
                { value: "ta", label: "Tamil" },
                { value: "hi", label: "Hindi" },
                { value: "si", label: "Sinhala" },
                { value: "ar", label: "Arabic" },
              ]}
            />
          </SimpleGrid>
          {tele.videoProvider !== "doctalk_meet" && (
            <TextInput
              label="Default Clinic BYO Meeting Room URL (Google Meet / MS Teams / Zoom)"
              placeholder="https://teams.microsoft.com/l/meetup-join/... or https://meet.google.com/xxx-yyyy-zzz"
              value={tele.byoMeetingUrl ?? ""}
              onChange={(e) => setTele({ ...tele, byoMeetingUrl: e.currentTarget.value })}
            />
          )}
          <Group gap="lg" wrap="wrap">
            <Switch
              label="Auto Captions"
              checked={tele.autoCaptions}
              onChange={(e) => setTele({ ...tele, autoCaptions: e.currentTarget.checked })}
            />
            <Switch
              label="Cloud Auto-Recording (Meet/Teams)"
              checked={tele.meetAutoRecording}
              onChange={(e) => setTele({ ...tele, meetAutoRecording: e.currentTarget.checked })}
            />
            <Switch
              label="Cloud Auto-Transcription"
              checked={tele.meetAutoTranscription}
              onChange={(e) => setTele({ ...tele, meetAutoTranscription: e.currentTarget.checked })}
            />
            <Switch
              label="Auto-record in DocTalk & save on close"
              checked={tele.autoStartVoiceAws}
              onChange={(e) => setTele({ ...tele, autoStartVoiceAws: e.currentTarget.checked })}
            />
            <Switch
              label="Auto-open WhatsApp Patient Invite"
              checked={tele.autoOpenWhatsAppInvite}
              onChange={(e) =>
                setTele({ ...tele, autoOpenWhatsAppInvite: e.currentTarget.checked })
              }
            />
          </Group>
          <Group justify="space-between" mt="xs">
            <Text fw={700} size="xs" c="dimmed">
              GOOGLE WORKSPACE MEET ADD-ON MANIFEST (RUN DOCTALK INSIDE GOOGLE MEET)
            </Text>
            <CopyButton value={meetAddonManifest}>
              {({ copied, copy }) => (
                <Button
                  size="xs"
                  variant="default"
                  leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  onClick={copy}
                >
                  {copied ? "Copied Manifest" : "Copy Meet Add-on JSON"}
                </Button>
              )}
            </CopyButton>
          </Group>
          <Code block>{meetAddonManifest}</Code>
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Box>
            <Title order={4}>Instant Local Backup &amp; Restore</Title>
            <Text size="xs" c="dimmed">
              Download your entire clinic database (patients, case sheets, Rx, labs, bills, catalog)
              as JSON or restore it on another computer in 1 click.
            </Text>
          </Box>
          <Group>
            <Button
              size="xs"
              variant="default"
              leftSection={<IconDownload size={14} />}
              onClick={() => {
                const snap = JSON.stringify(useClinicStore.getState(), null, 2);
                const blob = new Blob([snap], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `doctalk-backup-${clinicCode.toLowerCase()}.json`;
                a.click();
                URL.revokeObjectURL(url);
                notifications.show({
                  title: "Backup downloaded",
                  message: `Saved doctalk-backup-${clinicCode.toLowerCase()}.json`,
                  color: "green",
                });
              }}
            >
              Download Backup (.json)
            </Button>
            <FileButton
              accept="application/json"
              onChange={(file) => {
                if (!file) return;
                void file.text().then((txt) => {
                  const ok = restoreBackup(txt);
                  notifications.show({
                    title: ok ? "Backup restored" : "Invalid backup file",
                    message: ok
                      ? "Clinic data restored successfully."
                      : "Could not read DocTalk JSON backup.",
                    color: ok ? "green" : "red",
                  });
                });
              }}
            >
              {(props) => (
                <Button size="xs" variant="light" leftSection={<IconUpload size={14} />} {...props}>
                  Restore Backup
                </Button>
              )}
            </FileButton>
          </Group>
        </Group>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="sm">
          <Group justify="space-between">
            <Text fw={700} size="sm">
              1-Line EasyBook Website Embed (WordPress / Wix / HTML)
            </Text>
            <CopyButton value={embedSnippet}>
              {({ copied, copy }) => (
                <Button
                  size="xs"
                  leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  onClick={copy}
                >
                  {copied ? "Copied" : "Copy Script"}
                </Button>
              )}
            </CopyButton>
          </Group>
          <Code block>{embedSnippet}</Code>
          <Alert color="blue" variant="light">
            Need full multi-specialty HMS (ICU, OT, FEFO Pharmacy Inventory, LIS, TPA Claims, ABDM
            M1/M2/M3 &amp; Offline Desktop)?{" "}
            <Anchor
              href="https://www.medbrains.in?utm_source=doctalk&utm_medium=app&utm_campaign=settings"
              target="_blank"
              rel="noopener noreferrer"
              fw={700}
            >
              Checkout medbrains.in →
            </Anchor>
          </Alert>
        </Stack>
      </Card>
    </>
  );
}
