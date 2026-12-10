import { Box, Group, Loader, Stack, Text } from "@mantine/core";
import { useHasAllPermissions } from "@medbrains/stores";
import {
  type MedicineDecision,
  type Note,
  type NoteType,
  P,
  type SectionDecision,
  type SessionView,
} from "@medbrains/types";
import { IconMicrophone, IconPlayerStop, IconRefresh } from "@tabler/icons-react";
import { Alert, Badge, Button, Card } from "@/components/ui";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { DictationHandoff } from "./DictationHandoff";
import { DictationReview } from "./DictationReview";
import { DictationToolbar, LANGUAGE_OPTIONS, StepRail } from "./DictationToolbar";
import styles from "./dictation.module.scss";
import { useDictationSession } from "./useDictationSession";
import { formatClock, MAX_DICTATION_MS } from "./useRecorder";

interface DictationPanelProps {
  encounterId: string;
  /** The visit's notes, as the case sheet has them. */
  notes: Note[];
  /** Switches to another encounter workspace tab (e.g. `"prescriptions"`). */
  onOpenTab?: (tab: string) => void;
}

/** Resolves the active step index (0..3) for the 4-step conversation workflow bar. */
function resolveStep(busy: boolean, reviewing: boolean, hasSaved: boolean): number {
  if (busy) return 1;
  if (reviewing) return 2;
  return hasSaved ? 3 : 0;
}

/** Header row showing title, existing Case Sheet status badge, and 4-step workflow rail. */
function PanelHeader({
  myNote,
  idle,
  activeStep,
}: {
  myNote: Note | undefined;
  idle: boolean;
  activeStep: number;
}) {
  const signed = myNote?.status === "signed";
  return (
    <Group justify="space-between" wrap="wrap" gap="xs">
      <Group gap="xs" wrap="wrap">
        <Text fw={700}>Dictate this consultation</Text>
        {myNote && idle && (
          <Badge tone={signed ? "success" : "info"} size="xs">
            {signed
              ? `Signed · ${myNote.note_type_name}`
              : `Draft in Case sheet · ${myNote.note_type_name}`}
          </Badge>
        )}
      </Group>
      <StepRail activeStep={activeStep} />
    </Group>
  );
}

/** Active recording strip with live clock, hands-free status, and Stop control. */
function RecordingStrip({
  elapsedMs,
  langLabel,
  handsFree,
  onStop,
}: {
  elapsedMs: number;
  langLabel: string;
  handsFree: boolean;
  onStop: () => void;
}) {
  return (
    <Group gap="sm" role="status" wrap="wrap">
      <Box className={styles.recordingDot} aria-hidden />
      <Text size="sm" fw={600}>
        Recording {formatClock(elapsedMs)} of {formatClock(MAX_DICTATION_MS)} · {langLabel}
      </Text>
      {handsFree && (
        <Badge tone="info" size="xs">
          Hands-free · auto-stops on silence
        </Badge>
      )}
      <Button
        tone="danger"
        size="xs"
        leftSection={<IconPlayerStop size={16} aria-hidden />}
        aria-label="Stop dictation"
        onClick={onStop}
      >
        Stop
      </Button>
    </Group>
  );
}

/** Returns true only when the user holds dictation + notes permissions AND hospital AI is on. */
function useCanDictate(): boolean {
  const { enabled } = useAiEnabled();
  const hasPerms = useHasAllPermissions([P.OPD.DICTATION.USE, P.CLINICAL_NOTES.WRITE]);
  return hasPerms && enabled;
}

/**
 * Clinical Conversation & AI Note Builder: record multilingual Doctor-Patient
 * conversations (with optional hands-free auto-stop), convert into any clinical
 * note type, preserve the original transcript, and link to Case Sheet & Rx Pad.
 */
export function DictationPanel({ encounterId, notes, onOpenTab }: DictationPanelProps) {
  const canDictate = useCanDictate();
  const vm = useDictationSession(encounterId, notes, canDictate);
  if (!canDictate) return null;

  const recording = vm.recorder.state.kind === "recording" ? vm.recorder.state : null;
  const idle = !vm.activeSession && !vm.busy && !recording;
  const myNote = notes.find((n) => n.is_mine && n.status !== "entered_in_error");
  const hasSaved = Boolean(
    idle && (vm.savedNoteLabel || vm.latestSaved?.status === "saved" || myNote),
  );
  const langLabel = LANGUAGE_OPTIONS.find((l) => l.value === vm.lang)?.label ?? "Tamil + English";
  const noteName =
    vm.noteTypes.find((t) => t.code === vm.noteTypeCode)?.name ?? "Consultation note";

  return (
    <Card withBorder padding="md" aria-label="Dictation">
      <Stack gap="sm">
        <PanelHeader
          myNote={myNote}
          idle={idle}
          activeStep={resolveStep(vm.busy, Boolean(vm.activeSession), hasSaved)}
        />

        {idle && (
          <DictationToolbar
            lang={vm.lang}
            handsFree={vm.handsFree}
            noteTypeCode={vm.noteTypeCode}
            noteTypes={vm.noteTypes}
            selectedNoteName={noteName}
            hasOpenDraft={Boolean(vm.openDraft)}
            onChangeLang={vm.setLang}
            onChangeHandsFree={vm.setHandsFree}
            onChangeNoteType={vm.setNoteTypeCode}
            onStartRecording={vm.startFreshRecording}
            onUpload={(file) => void vm.upload(file)}
          />
        )}

        {idle && !hasSaved && (
          <Text size="xs" c="dimmed">
            Full Doctor-Patient conversations in {langLabel} are transcribed, drafted into{" "}
            {noteName}, and kept alongside the original verbatim transcript. You review every
            section before anything is saved.
          </Text>
        )}

        {hasSaved && (
          <DictationHandoff
            session={vm.latestSaved}
            notes={notes}
            noteTypes={vm.noteTypes}
            queuedRxCount={vm.queuedRxCount}
            savedNoteLabel={vm.savedNoteLabel}
            onContinueConversing={vm.startFreshRecording}
            onConvertToNoteType={vm.latestSaved?.draft ? vm.reopenForNoteType : undefined}
            onOpenTab={onOpenTab}
          />
        )}

        {vm.recorder.state.kind === "unavailable" && (
          <Alert tone="warning" title="Cannot record">
            <Text size="sm">{vm.recorder.state.reason}</Text>
          </Alert>
        )}

        {recording && (
          <RecordingStrip
            elapsedMs={recording.elapsedMs}
            langLabel={langLabel}
            handsFree={vm.handsFree}
            onStop={vm.recorder.stop}
          />
        )}

        {vm.busy && (
          <Group gap="sm" role="status" wrap="wrap">
            <Loader type="ecg" size={88} />
            <Text size="sm">
              Transcribing {langLabel} conversation and drafting {noteName}. You can keep working on
              the visit.
            </Text>
          </Group>
        )}

        {vm.activeSession && !vm.busy && (
          <SessionResult
            session={vm.activeSession}
            saving={vm.saving}
            noteTypeCode={vm.noteTypeCode}
            noteTypes={vm.noteTypes}
            hasOpenDraft={Boolean(vm.openDraft)}
            saveMode={vm.saveMode}
            onChangeNoteType={vm.setNoteTypeCode}
            onChangeSaveMode={vm.setSaveMode}
            onRetry={() => vm.activeSession && vm.retrySession(vm.activeSession.id)}
            onRecordAgain={vm.startFreshRecording}
            onDismiss={vm.dismiss}
            onSave={vm.saveSession}
          />
        )}
      </Stack>
    </Card>
  );
}

interface SessionResultProps {
  session: SessionView;
  saving: boolean;
  noteTypeCode: string;
  noteTypes: NoteType[];
  hasOpenDraft: boolean;
  saveMode: "append" | "new";
  onChangeNoteType: (code: string) => void;
  onChangeSaveMode: (mode: "append" | "new") => void;
  onRetry: () => void;
  onRecordAgain: () => void;
  onDismiss: () => void;
  onSave: (sections: SectionDecision[], medicines: MedicineDecision[]) => void;
}

/** A draft to review, or the step that failed with clear one-click recovery. */
function SessionResult(props: SessionResultProps) {
  const { session } = props;
  if (session.status === "drafted" && session.draft) {
    return (
      <DictationReview
        session={session}
        saving={props.saving}
        noteTypeCode={props.noteTypeCode}
        noteTypes={props.noteTypes}
        hasOpenDraft={props.hasOpenDraft}
        saveMode={props.saveMode}
        onChangeNoteType={props.onChangeNoteType}
        onChangeSaveMode={props.onChangeSaveMode}
        onSave={props.onSave}
      />
    );
  }
  const canRetry = session.status === "stt_failed" || session.status === "llm_failed";
  const isWarning = session.status === "no_speech" || session.failure === "llm_empty";
  return (
    <Stack gap="sm">
      <Alert
        tone={isWarning ? "warning" : "danger"}
        title={session.status === "llm_failed" ? "Not drafted" : "Not transcribed"}
      >
        <Text size="sm">
          {session.message ?? "Dictation did not work. Type the note as usual."}
        </Text>
      </Alert>
      {session.transcript && (
        <Card withBorder padding="sm">
          <Text fw={600} size="sm">
            What you said
          </Text>
          <Text size="sm" className={styles.transcript} data-testid="dictation-transcript">
            {session.transcript}
          </Text>
        </Card>
      )}
      <Group gap="xs" wrap="wrap">
        <Button
          tone="primary"
          size="xs"
          leftSection={<IconMicrophone size={16} aria-hidden />}
          onClick={props.onRecordAgain}
        >
          Start conversing again
        </Button>
        {canRetry && (
          <Button
            tone="tertiary"
            size="xs"
            leftSection={<IconRefresh size={16} aria-hidden />}
            onClick={props.onRetry}
          >
            Try again
          </Button>
        )}
        <Button tone="ghost" size="xs" onClick={props.onDismiss}>
          Type the note instead
        </Button>
      </Group>
    </Stack>
  );
}
