import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import type {
  DictationDecision,
  DraftSection,
  MedicineDecision,
  ModelMedicine,
  NoteType,
  SectionDecision,
  SessionView,
} from "@medbrains/types";
import { IconCheck, IconChecks, IconPill, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { AiLabel, Badge, Button, Card, TextArea } from "@/components/ui";
import { DictationReviewFooter } from "./DictationReviewFooter";
import styles from "./dictation.module.scss";

interface DictationReviewProps {
  session: SessionView;
  saving: boolean;
  noteTypeCode: string;
  noteTypes: NoteType[];
  hasOpenDraft: boolean;
  saveMode: "append" | "new";
  onChangeNoteType: (code: string) => void;
  onChangeSaveMode: (mode: "append" | "new") => void;
  /** Every suggestion has a decision; save the accepted ones. */
  onSave: (sections: SectionDecision[], medicines: MedicineDecision[]) => void;
}

type Decided = DictationDecision | null;

/** A drafted medicine as the one line the doctor reads and decides on. */
export function medicineLine(m: ModelMedicine): string {
  return [m.name, m.dose, m.frequency, m.duration, m.route].filter(Boolean).join(" ");
}

/**
 * Step 3 Review & Convert workspace: original verbatim conversation beside the
 * AI-drafted note sections and medicines, with Accept All and note-type conversion.
 */
export function DictationReview(props: DictationReviewProps) {
  const { session, noteTypeCode, noteTypes } = props;
  const draft = session.draft ?? { sections: [], medicines: [] };
  const [texts, setTexts] = useState(() => draft.sections.map((s) => s.text));
  const [sectionCalls, setSectionCalls] = useState<Decided[]>(() => draft.sections.map(() => null));
  const [medicineCalls, setMedicineCalls] = useState<Decided[]>(() =>
    draft.medicines.map(() => null),
  );
  const undecided = [...sectionCalls, ...medicineCalls].filter((d) => d === null).length;
  const noteTypeName = noteTypes.find((t) => t.code === noteTypeCode)?.name ?? "Consultation note";

  /** Accepts every undecided draft section and medicine suggestion in one click. */
  const acceptAll = () => {
    setSectionCalls((all) => all.map((c) => c ?? "accepted"));
    setMedicineCalls((all) => all.map((c) => c ?? "accepted"));
  };

  /** Submits section and medicine review decisions (accepting or rejecting all). */
  const save = (rejectAll: boolean) =>
    props.onSave(
      draft.sections.map((s, i) => ({
        code: s.code,
        decision: rejectAll ? "rejected" : (sectionCalls[i] ?? "rejected"),
        text: texts[i],
      })),
      draft.medicines.map((_, index) => ({
        index,
        decision: rejectAll ? "rejected" : (medicineCalls[index] ?? "rejected"),
      })),
    );

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <TranscriptCard session={session} />
        <Stack gap="sm">
          <Group justify="space-between" wrap="wrap">
            <Group gap="xs">
              <Text fw={600} size="sm">
                Draft · {noteTypeName}
              </Text>
              <AiLabel size="xs" text="generated" aria-label="AI-drafted from your dictation" />
            </Group>
            {undecided > 0 && (
              <Button
                tone="tertiary"
                size="xs"
                leftSection={<IconChecks size={14} aria-hidden />}
                onClick={acceptAll}
              >
                Accept all
              </Button>
            )}
          </Group>
          {draft.sections.map((section, i) => (
            <DraftSectionCard
              key={section.code}
              section={section}
              text={texts[i] ?? ""}
              decision={sectionCalls[i] ?? null}
              onChangeText={(value) => setTexts((all) => all.map((t, j) => (j === i ? value : t)))}
              onDecide={(d) => setSectionCalls((all) => all.map((c, j) => (j === i ? d : c)))}
            />
          ))}
          {draft.medicines.length > 0 && (
            <MedicinesCard
              medicines={draft.medicines}
              calls={medicineCalls}
              onDecide={(index, d) =>
                setMedicineCalls((all) => all.map((c, j) => (j === index ? d : c)))
              }
            />
          )}
        </Stack>
      </SimpleGrid>
      <DictationReviewFooter
        noteTypeCode={noteTypeCode}
        noteTypeName={noteTypeName}
        noteTypes={noteTypes}
        hasOpenDraft={props.hasOpenDraft}
        saveMode={props.saveMode}
        undecided={undecided}
        saving={props.saving}
        onChangeNoteType={props.onChangeNoteType}
        onChangeSaveMode={props.onChangeSaveMode}
        onRejectAll={() => save(true)}
        onSave={() => save(false)}
      />
    </Stack>
  );
}

/** Editable card for one AI-drafted note section with Accept / Reject controls. */
function DraftSectionCard({
  section,
  text,
  decision,
  onChangeText,
  onDecide,
}: {
  section: DraftSection;
  text: string;
  decision: Decided;
  onChangeText: (value: string) => void;
  onDecide: (decision: DictationDecision) => void;
}) {
  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text fw={600} size="sm">
            {section.title}
          </Text>
          <DecisionBadge decision={decision} edited={text !== section.text} />
        </Group>
        <TextArea
          label={`${section.title} as drafted`}
          autosize
          minRows={2}
          value={text}
          onChange={(e) => onChangeText(e.currentTarget.value)}
        />
        <DecisionButtons
          subject={section.title}
          acceptLabel="Accept"
          decision={decision}
          onDecide={onDecide}
        />
      </Stack>
    </Card>
  );
}

/** Displays the preserved verbatim transcript alongside residency metadata. */
function TranscriptCard({ session }: { session: SessionView }) {
  return (
    <Card withBorder padding="md">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap">
          <Text fw={600} size="sm">
            What you said
          </Text>
          <Badge tone="neutral" size="xs">
            {session.stt_adapter === "cloud"
              ? "India cloud (ap-south-1)"
              : "This hospital's server"}
          </Badge>
        </Group>
        <Text size="sm" className={styles.transcript} data-testid="dictation-transcript">
          {session.transcript}
        </Text>
        <Text size="xs" c="dimmed">
          Original verbatim transcript stays preserved with this visit after saving.
        </Text>
      </Stack>
    </Card>
  );
}

/** Renders drafted medicines with Accept-to-Rx-pad / Reject controls. */
function MedicinesCard({
  medicines,
  calls,
  onDecide,
}: {
  medicines: ModelMedicine[];
  calls: Decided[];
  onDecide: (index: number, decision: DictationDecision) => void;
}) {
  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group gap="xs">
          <IconPill size={16} aria-hidden />
          <Text fw={600} size="sm">
            Medicines for Prescription pad
          </Text>
        </Group>
        <Text size="xs" c="dimmed">
          Accepted medicines queue on the Prescriptions tab for allergy, interaction, and schedule
          checks.
        </Text>
        {medicines.map((m, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a draft never changes once made; its position is the medicine's identity.
          <Group key={`${m.name}-${index}`} justify="space-between" wrap="nowrap">
            <Text size="sm">{medicineLine(m)}</Text>
            <DecisionButtons
              subject={m.name}
              acceptLabel="Add to prescription pad"
              decision={calls[index] ?? null}
              onDecide={(d) => onDecide(index, d)}
            />
          </Group>
        ))}
      </Stack>
    </Card>
  );
}

/** Accept and Reject as a pressed pair, named for what they decide. */
function DecisionButtons({
  subject,
  acceptLabel,
  decision,
  onDecide,
}: {
  subject: string;
  acceptLabel: string;
  decision: Decided;
  onDecide: (decision: DictationDecision) => void;
}) {
  return (
    <Group gap="xs">
      <Button
        tone={decision === "accepted" ? "primary" : "tertiary"}
        size="xs"
        leftSection={<IconCheck size={16} aria-hidden />}
        aria-pressed={decision === "accepted"}
        aria-label={`${acceptLabel}: ${subject}`}
        onClick={() => onDecide("accepted")}
      >
        {acceptLabel}
      </Button>
      <Button
        tone={decision === "rejected" ? "danger" : "danger-ghost"}
        size="xs"
        leftSection={<IconX size={16} aria-hidden />}
        aria-pressed={decision === "rejected"}
        aria-label={`Reject: ${subject}`}
        onClick={() => onDecide("rejected")}
      >
        Reject
      </Button>
    </Group>
  );
}

/** The decision in words, never colour alone. */
function DecisionBadge({ decision, edited }: { decision: Decided; edited: boolean }) {
  if (decision === "rejected") return <Badge tone="danger">Rejected</Badge>;
  if (decision === "accepted")
    return <Badge tone="success">{edited ? "Edited" : "Accepted"}</Badge>;
  return <Badge tone="neutral">{edited ? "Edited, not decided" : "Not decided"}</Badge>;
}
