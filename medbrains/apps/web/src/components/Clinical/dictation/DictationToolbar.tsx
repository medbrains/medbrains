import { Box, FileButton, Group, Select, Switch } from "@mantine/core";
import type { NoteType } from "@medbrains/types";
import { IconCheck, IconLanguage, IconMicrophone, IconUpload } from "@tabler/icons-react";
import { Badge, Button } from "@/components/ui";
import styles from "./dictation.module.scss";

const DURATION_READ_MS = 3000;

/** Indian multilingual speech presets supported by AWS Transcribe Streaming (`ap-south-1`). */
export const LANGUAGE_OPTIONS = [
  { value: "ta-IN,en-IN", label: "Tamil + English (Auto)" }, // world-ok: AWS Transcribe BCP-47 speech code
  { value: "hi-IN,en-IN", label: "Hindi + English (Auto)" }, // world-ok: AWS Transcribe BCP-47 speech code
  { value: "te-IN,en-IN", label: "Telugu + English (Auto)" }, // world-ok: AWS Transcribe BCP-47 speech code
  { value: "kn-IN,en-IN", label: "Kannada + English (Auto)" }, // world-ok: AWS Transcribe BCP-47 speech code
  { value: "ml-IN,en-IN", label: "Malayalam + English (Auto)" }, // world-ok: AWS Transcribe BCP-47 speech code
  { value: "mr-IN,en-IN", label: "Marathi + English (Auto)" }, // world-ok: AWS Transcribe BCP-47 speech code
  { value: "bn-IN,en-IN", label: "Bengali + English (Auto)" }, // world-ok: AWS Transcribe BCP-47 speech code
  { value: "en-IN", label: "English (India)" }, // world-ok: AWS Transcribe BCP-47 speech code
];

const WORKFLOW_STEPS = [
  "1. Converse",
  "2. Transcribe & Draft",
  "3. Review & Convert",
  "4. Sign & Prescribe",
];

/** Reads an uploaded audio file's duration in milliseconds (0 when unreadable). */
export function audioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    /** Resolves audio duration and cleans up the object URL. */
    const done = (ms: number) => {
      clearTimeout(giveUp);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(ms) ? ms : 0);
    };
    const giveUp = setTimeout(() => done(0), DURATION_READ_MS);
    audio.onloadedmetadata = () => done(audio.duration * 1000);
    audio.onerror = () => done(0);
    audio.src = url;
  });
}

/** Compact 4-step workflow bar matching the Stitch Conversation Studio design. */
export function StepRail({ activeStep }: { activeStep: number }) {
  return (
    <Box className={styles.stepRail} aria-label="Conversation workflow steps">
      {WORKFLOW_STEPS.map((label, idx) => {
        const done = idx < activeStep;
        const active = idx === activeStep;
        const cls = `${styles.stepChip} ${done ? styles.stepDone : active ? styles.stepActive : ""}`;
        return (
          <Box key={label} className={cls}>
            {done && <IconCheck size={12} aria-hidden />}
            <span>{label}</span>
          </Box>
        );
      })}
    </Box>
  );
}

interface DictationToolbarProps {
  lang: string;
  handsFree: boolean;
  noteTypeCode: string;
  noteTypes: NoteType[];
  selectedNoteName: string;
  hasOpenDraft: boolean;
  onChangeLang: (value: string) => void;
  onChangeHandsFree: (enabled: boolean) => void;
  onChangeNoteType: (value: string) => void;
  onStartRecording: () => void;
  onUpload: (file: File | null) => void;
}

/** Top toolbar for language selection, target note type conversion, hands-free toggle, and start/upload controls. */
export function DictationToolbar({
  lang,
  handsFree,
  noteTypeCode,
  noteTypes,
  selectedNoteName,
  hasOpenDraft,
  onChangeLang,
  onChangeHandsFree,
  onChangeNoteType,
  onStartRecording,
  onUpload,
}: DictationToolbarProps) {
  return (
    <Box className={styles.toolbar}>
      <Group gap="xs" wrap="wrap">
        <Select
          aria-label="Conversation language"
          size="xs"
          w={195}
          leftSection={<IconLanguage size={14} aria-hidden />}
          value={lang}
          data={LANGUAGE_OPTIONS}
          onChange={(v) => v && onChangeLang(v)}
        />
        {noteTypes.length > 0 && (
          <Select
            aria-label="Target note type"
            size="xs"
            w={205}
            value={noteTypeCode}
            data={noteTypes.map((nt) => ({ value: nt.code, label: `Convert to: ${nt.name}` }))}
            onChange={(v) => v && onChangeNoteType(v)}
          />
        )}
        <Badge tone="neutral" size="xs">
          {hasOpenDraft
            ? `Target: Append to open ${selectedNoteName}`
            : `Target: New ${selectedNoteName} draft`}
        </Badge>
        <Switch
          size="xs"
          label="Hands-free"
          checked={handsFree}
          onChange={(e) => onChangeHandsFree(e.currentTarget.checked)}
        />
      </Group>
      <Group gap="xs">
        <Button
          tone="primary"
          size="xs"
          leftSection={<IconMicrophone size={16} aria-hidden />}
          onClick={onStartRecording}
        >
          Start conversing
        </Button>
        <FileButton onChange={onUpload} accept="audio/*">
          {(props) => (
            <Button
              {...props}
              tone="tertiary"
              size="xs"
              leftSection={<IconUpload size={16} aria-hidden />}
            >
              Upload recording
            </Button>
          )}
        </FileButton>
      </Group>
    </Box>
  );
}
