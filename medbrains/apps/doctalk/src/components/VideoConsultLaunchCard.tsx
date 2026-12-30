/**
 * Main Step-1 video consultation launchpad card (Google Meet / BYO, native WebRTC, Meet Add-on).
 */
import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Code,
  CopyButton,
  Group,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import {
  IconBrandWhatsapp,
  IconCheck,
  IconCloudDownload,
  IconCopy,
  IconExternalLink,
  IconMicrophone,
  IconPlayerRecord,
  IconPlayerStop,
  IconRefresh,
  IconSettings,
  IconVideo,
} from "@tabler/icons-react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import type { ClinicProfile, TelehealthSettings, VisitItem } from "../store/clinicTypes";
import { NativeWebRtcCall } from "./NativeWebRtcCall";

export interface VideoConsultLaunchCardProps {
  clinic: ClinicProfile;
  visit: VisitItem;
  tele: TelehealthSettings;
  patchTele: (patch: Partial<TelehealthSettings>) => void;
  mode: TelehealthSettings["defaultMode"];
  setMode: (next: TelehealthSettings["defaultMode"]) => void;
  providerLabel: string;
  hasLiveRoom: boolean;
  effectiveMeetingUrl: string;
  nativeActive: boolean;
  setNativeActive: (v: boolean) => void;
  nativePatientUrl: string;
  rtcRoomId: string;
  meetAddonUrl: string;
  recording: boolean;
  recordModeLabel: string;
  uploading: boolean;
  syncingCloud: boolean;
  creatingRoom: boolean;
  onOpenSettings: () => void;
  onStartMeeting: () => void;
  onStartRecording: (bothSides: boolean) => void;
  onStopRecording: () => void;
  onSyncCloudTranscript: () => void;
}

/** Renders the mode selector, active call launcher, and recording controls. */
export function VideoConsultLaunchCard({
  clinic,
  visit,
  tele,
  patchTele,
  mode,
  setMode,
  providerLabel,
  hasLiveRoom,
  effectiveMeetingUrl,
  nativeActive,
  setNativeActive,
  nativePatientUrl,
  rtcRoomId,
  meetAddonUrl,
  recording,
  recordModeLabel,
  uploading,
  syncingCloud,
  creatingRoom,
  onOpenSettings,
  onStartMeeting,
  onStartRecording,
  onStopRecording,
  onSyncCloudTranscript,
}: VideoConsultLaunchCardProps) {
  return (
    <Card withBorder padding="lg" radius="md">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Group gap="xs">
            <IconVideo size={18} />
            <Text fw={700} size="md">
              Step 1 · Video Call &amp; Audio Recording
            </Text>
            {recording && (
              <Badge color="red" variant="filled">
                REC · {recordModeLabel === "meet_and_mic" ? "Meet + Mic" : "Doctor Mic"}
              </Badge>
            )}
          </Group>

          <Group gap="xs" wrap="wrap">
            <SegmentedControl
              size="xs"
              value={mode}
              onChange={(v) => {
                const next = v as TelehealthSettings["defaultMode"];
                setMode(next);
                patchTele({ defaultMode: next });
              }}
              data={[
                { label: "Google Meet / BYO", value: "google_meet" },
                { label: "In-Screen Video", value: "native_webrtc" },
                { label: "Meet Add-on", value: "meet_addon" },
              ]}
            />
            <Button
              size="xs"
              variant="default"
              leftSection={<IconSettings size={14} />}
              onClick={onOpenSettings}
            >
              Call Settings
            </Button>
          </Group>
        </Group>

        {mode === "google_meet" && (
          <Card withBorder padding="md" radius="sm">
            <Stack gap="sm">
              <Group justify="space-between" wrap="wrap" gap="sm">
                <Box>
                  <Text fw={700} size="sm">
                    {hasLiveRoom
                      ? `${providerLabel} Ready: ${visit.meetUrl}`
                      : `${providerLabel} · ${tele.meetAccessType} · ${tele.defaultDurationMins} min · Captions: ${tele.captionLang}`}
                  </Text>
                  <Text size="xs" c="dimmed" mt={2}>
                    Opens docked on the right. When you close the call window, DocTalk saves the
                    recording and jumps straight to Step 2 · Raw Transcript.
                  </Text>
                </Box>
                <Group gap="xs" wrap="wrap">
                  <Button
                    loading={creatingRoom}
                    leftSection={
                      hasLiveRoom ? <IconExternalLink size={15} /> : <IconRefresh size={15} />
                    }
                    onClick={onStartMeeting}
                  >
                    {hasLiveRoom ? `Open ${providerLabel}` : `Start ${providerLabel}`}
                  </Button>
                  {hasLiveRoom && (
                    <>
                      <CopyButton value={effectiveMeetingUrl}>
                        {({ copied, copy }) => (
                          <Button
                            variant="default"
                            leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                            onClick={copy}
                          >
                            {copied ? "Copied" : "Copy Link"}
                          </Button>
                        )}
                      </CopyButton>
                      <Button
                        component="a"
                        href={buildWhatsAppUrl(
                          visit.phone,
                          `Hello ${visit.patient}, your video consultation with ${clinic.doctor} at ${clinic.name} (${visit.token}) is ready: ${effectiveMeetingUrl}`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        color="green"
                        variant="light"
                        leftSection={<IconBrandWhatsapp size={15} />}
                      >
                        WhatsApp Patient
                      </Button>
                    </>
                  )}
                </Group>
              </Group>
            </Stack>
          </Card>
        )}

        {mode === "native_webrtc" && (
          <Stack gap="sm">
            <Group justify="space-between" wrap="wrap" gap="xs">
              <Text size="xs" c="dimmed">
                100% native <strong>docta.lk</strong> encrypted P2P video — zero login wall for
                patients.
              </Text>
              <Group gap="xs" wrap="wrap">
                {!nativeActive && (
                  <Button
                    size="xs"
                    leftSection={<IconVideo size={14} />}
                    onClick={() => {
                      setNativeActive(true);
                      if (tele.autoStartVoiceAws && !recording) void onStartRecording(false);
                    }}
                  >
                    Start In-Screen Video
                  </Button>
                )}
                <CopyButton value={nativePatientUrl}>
                  {({ copied, copy }) => (
                    <Button
                      size="xs"
                      variant="default"
                      leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                      onClick={copy}
                    >
                      {copied ? "Copied" : "Copy Patient Link"}
                    </Button>
                  )}
                </CopyButton>
                <Button
                  component="a"
                  href={buildWhatsAppUrl(
                    visit.phone,
                    `Hello ${visit.patient}, tap to join your direct video consultation with ${clinic.doctor} at ${clinic.name}: ${nativePatientUrl}`,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  size="xs"
                  color="green"
                  variant="light"
                  leftSection={<IconBrandWhatsapp size={14} />}
                >
                  WhatsApp Patient
                </Button>
              </Group>
            </Group>
            {nativeActive && (
              <NativeWebRtcCall
                serverBase={clinic.liveConnectedServer || clinic.server || "https://api.docta.lk"}
                roomId={rtcRoomId}
                participantRole="doctor"
                displayName={clinic.doctor}
                startWithCameraOn={tele.startWithCameraOn}
                startWithMicOn={tele.startWithMicOn}
                onEndCall={() => {
                  setNativeActive(false);
                  if (recording) onStopRecording();
                }}
              />
            )}
          </Stack>
        )}

        {mode === "meet_addon" && (
          <Alert color="grape" variant="light">
            <Group justify="space-between" wrap="wrap" gap="sm">
              <Box>
                <Text size="sm" fw={600}>
                  Run DocTalk Inside Google Meet's Right Sidebar
                </Text>
                <Code mt={4}>{meetAddonUrl}</Code>
              </Box>
              <Button
                component="a"
                href={meetAddonUrl}
                target="_blank"
                rel="noopener noreferrer"
                size="xs"
                color="grape"
                leftSection={<IconExternalLink size={14} />}
              >
                Open Side Panel Preview
              </Button>
            </Group>
          </Alert>
        )}

        <Group justify="space-between" wrap="wrap" gap="xs" pt="xs">
          <Text size="xs" c="dimmed">
            Need both doctor + patient audio recorded? Use <strong>Record Meet + Mic</strong> and
            tick "Share tab audio".
          </Text>
          <Group gap="xs" wrap="wrap">
            {recording ? (
              <Button
                color="red"
                loading={uploading}
                leftSection={<IconPlayerStop size={15} />}
                onClick={onStopRecording}
              >
                Stop &amp; Transcribe Now
              </Button>
            ) : (
              <>
                <Button
                  size="xs"
                  color="red"
                  variant="light"
                  loading={uploading}
                  leftSection={<IconPlayerRecord size={14} />}
                  onClick={() => void onStartRecording(true)}
                >
                  Record Meet + Mic
                </Button>
                <Button
                  size="xs"
                  color="grape"
                  loading={uploading}
                  leftSection={<IconMicrophone size={14} />}
                  onClick={() => void onStartRecording(false)}
                >
                  Record Mic (AWS Voice)
                </Button>
              </>
            )}
            {hasLiveRoom && (
              <Button
                size="xs"
                variant="default"
                loading={syncingCloud}
                leftSection={<IconCloudDownload size={14} />}
                onClick={() => void onSyncCloudTranscript()}
              >
                Pull Google Cloud Transcript
              </Button>
            )}
          </Group>
        </Group>
      </Stack>
    </Card>
  );
}
