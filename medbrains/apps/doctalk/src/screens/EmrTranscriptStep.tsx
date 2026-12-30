/**
 * Step 2 (Transcript) panel for DocTalk EMR: saved audio clips and raw verbatim transcript.
 */
import {
  Alert,
  Badge,
  Button,
  Card,
  CopyButton,
  Group,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
} from "@mantine/core";
import {
  IconArrowRight,
  IconCheck,
  IconCopy,
  IconDownload,
  IconMicrophone,
  IconMicrophoneOff,
  IconSparkles,
  IconVideo,
} from "@tabler/icons-react";
import type { ConsultRecording } from "../store/clinicTypes";

export interface EmrTranscriptStepProps {
  recordings: ConsultRecording[];
  transcribingRecId: string | null;
  speechLang: string;
  setSpeechLang: (v: string) => void;
  listening: boolean;
  transcript: string;
  setTranscript: (v: string) => void;
  onGoToVideo: () => void;
  onTranscribeClip: (rec: ConsultRecording) => void;
  onOpenRawModal: () => void;
  onToggleDictation: () => void;
  onExtractToCaseSheet: () => void;
  onWriteManually: () => void;
}

/** Renders saved consultation recordings alongside the editable verbatim transcript. */
export function EmrTranscriptStep({
  recordings,
  transcribingRecId,
  speechLang,
  setSpeechLang,
  listening,
  transcript,
  setTranscript,
  onGoToVideo,
  onTranscribeClip,
  onOpenRawModal,
  onToggleDictation,
  onExtractToCaseSheet,
  onWriteManually,
}: EmrTranscriptStepProps) {
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md" pt="md" style={{ alignItems: "start" }}>
      <Card withBorder padding="md">
        <Stack gap="sm">
          <Group justify="space-between">
            <Text fw={700} size="sm">
              Saved Consult Audio ({recordings.length})
            </Text>
            <Button
              size="xs"
              variant="subtle"
              leftSection={<IconVideo size={14} />}
              onClick={() => onGoToVideo()}
            >
              + New Recording
            </Button>
          </Group>

          {recordings.length === 0 ? (
            <Alert color="blue" variant="light">
              No audio clips saved for this visit yet. Start a call in Step 1 or use Live Dictation
              on the right.
            </Alert>
          ) : (
            recordings.map((rec) => (
              <Card key={rec.id} withBorder padding="sm" radius="sm">
                <Stack gap="xs">
                  <Group justify="space-between" wrap="wrap" gap="xs">
                    <Group gap="xs">
                      <Badge size="xs" variant="light" color="blue">
                        {rec.source === "meet_and_mic"
                          ? "Meet + Mic"
                          : rec.source === "google_meet_cloud"
                            ? "Google Cloud"
                            : "Doctor Mic"}
                      </Badge>
                      <Text size="xs" fw={600}>
                        {rec.createdAt}
                        {rec.durationSec > 0 ? ` · ${rec.durationSec}s` : ""}
                      </Text>
                    </Group>
                    <Group gap="xs">
                      {rec.audioUrl && (
                        <Button
                          size="xs"
                          color="grape"
                          variant="light"
                          loading={transcribingRecId === rec.id}
                          leftSection={<IconSparkles size={13} />}
                          onClick={() => void onTranscribeClip(rec)}
                        >
                          {rec.transcript ? "Re-Transcribe (AWS)" : "Transcribe (AWS)"}
                        </Button>
                      )}
                      {rec.audioUrl && (
                        <Button
                          component="a"
                          href={rec.audioUrl}
                          download={`doctalk-${rec.id}.webm`}
                          size="xs"
                          variant="default"
                          leftSection={<IconDownload size={13} />}
                        >
                          Download
                        </Button>
                      )}
                    </Group>
                  </Group>
                  {rec.audioUrl && (
                    <audio controls src={rec.audioUrl} style={{ width: "100%", height: 34 }}>
                      <track kind="captions" />
                    </audio>
                  )}
                  {rec.transcript && (
                    <Button
                      size="xs"
                      variant="subtle"
                      onClick={() => {
                        setTranscript(rec.transcript ?? "");
                        onOpenRawModal();
                      }}
                    >
                      View Raw Transcript in Modal →
                    </Button>
                  )}
                </Stack>
              </Card>
            ))
          )}
        </Stack>
      </Card>

      <Card withBorder padding="md">
        <Stack gap="sm">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text fw={700} size="sm">
              Raw Transcript (Verbatim)
            </Text>
            <Group gap="xs">
              <Select
                size="xs"
                w={125}
                aria-label="Dictation language"
                value={speechLang}
                onChange={(v) => setSpeechLang(v ?? "en-IN")} // world-ok: default dictation locale fallback
                data={[
                  { value: "en-IN", label: "English (IN)" },
                  { value: "ta-IN", label: "Tamil (IN)" },
                  { value: "hi-IN", label: "Hindi (IN)" },
                  { value: "si-LK", label: "Sinhala (LK)" },
                ]}
              />
              <Button
                size="xs"
                color={listening ? "red" : "blue"}
                variant={listening ? "filled" : "light"}
                leftSection={
                  listening ? <IconMicrophoneOff size={14} /> : <IconMicrophone size={14} />
                }
                onClick={onToggleDictation}
              >
                {listening ? "Stop Mic" : "Live Dictate"}
              </Button>
              <Button
                size="xs"
                variant="default"
                disabled={!transcript.trim()}
                onClick={onOpenRawModal}
              >
                Full Modal
              </Button>
              <CopyButton value={transcript}>
                {({ copied, copy }) => (
                  <Button
                    size="xs"
                    variant="default"
                    disabled={!transcript.trim()}
                    leftSection={copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
                    onClick={copy}
                  >
                    {copied ? "Copied" : "Copy Raw"}
                  </Button>
                )}
              </CopyButton>
            </Group>
          </Group>

          <Textarea
            placeholder="Raw spoken transcript from AWS Transcribe, Google Meet, or Live Dictation appears here. You can also paste or edit verbatim notes directly..."
            minRows={10}
            autosize
            value={transcript}
            onChange={(e) => setTranscript(e.currentTarget.value)}
          />

          <Group justify="space-between" wrap="wrap">
            <Text size="xs" c="dimmed">
              {transcript.trim()
                ? `${transcript.trim().split(/\s+/).length} words in raw transcript`
                : "Waiting for recording transcription or live dictation"}
            </Text>
            <Group gap="xs">
              <Button
                variant="light"
                color="grape"
                leftSection={<IconSparkles size={15} />}
                onClick={onExtractToCaseSheet}
              >
                AI Draft Case Sheet →
              </Button>
              <Button
                variant="default"
                rightSection={<IconArrowRight size={15} />}
                onClick={() => onWriteManually()}
              >
                Write Manually
              </Button>
            </Group>
          </Group>
        </Stack>
      </Card>
    </SimpleGrid>
  );
}
