import { Box, Collapse, Group, Menu, Stack, Text } from "@mantine/core";
import type { Note, NoteType, SessionView } from "@medbrains/types";
import {
  IconArrowDown,
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconFileText,
  IconMicrophone,
  IconPill,
  IconSparkles,
} from "@tabler/icons-react";
import { useState } from "react";
import { Badge, Button, Card } from "@/components/ui";
import styles from "./dictation.module.scss";

interface DictationHandoffProps {
  /** Latest saved session, holding the preserved verbatim transcript and optional draft. */
  session: SessionView | null;
  /** Existing notes on this visit so we display live Draft / Signed status. */
  notes: Note[];
  /** Note types this clinician may convert the transcript into. */
  noteTypes: NoteType[];
  /** Number of AI-dictated medicines currently waiting on the Prescriptions tab. */
  queuedRxCount: number;
  /** Last saved note type label (from the just-completed save, if any). */
  savedNoteLabel?: string;
  /** Starts another conversation recording. */
  onContinueConversing: () => void;
  /** Re-opens the draft review targeting a different note type. */
  onConvertToNoteType?: (noteTypeCode: string) => void;
  /** Switches to another tab on the encounter (e.g. `"prescriptions"`). */
  onOpenTab?: (tab: string) => void;
}

/** Scrolls smoothly to the Case Sheet directly below the conversation studio. */
function scrollToCaseSheet() {
  document
    .getElementById("visit-case-sheet")
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * Step 4 Linked Handoff Bar: keeps saved status, next-step linkages (Case Sheet,
 * Prescription Pad, Note-Type conversion), and the collapsible original verbatim
 * transcript accessible without crowding the Case Sheet.
 */
export function DictationHandoff({
  session,
  notes,
  noteTypes,
  queuedRxCount,
  savedNoteLabel,
  onContinueConversing,
  onConvertToNoteType,
  onOpenTab,
}: DictationHandoffProps) {
  const [showTranscript, setShowTranscript] = useState(false);

  const myActiveNotes = notes.filter((n) => n.is_mine && n.status !== "entered_in_error");
  const latestNote = myActiveNotes[0];
  const noteStatus = latestNote?.status === "signed" ? "Signed" : "Draft";
  const label = savedNoteLabel ?? latestNote?.note_type_name ?? "Consultation note";
  const hasTranscript = Boolean(session?.transcript?.trim());
  const canConvert = Boolean(session?.draft && onConvertToNoteType && noteTypes.length > 1);

  return (
    <Stack gap="xs">
      <Box className={styles.handoffBar}>
        <Group gap="xs" wrap="wrap">
          <Badge tone="success" size="xs" leftSection={<IconCheck size={12} aria-hidden />}>
            Saved to {label} ({noteStatus})
          </Badge>
          {queuedRxCount > 0 && (
            <Badge tone="info" size="xs" leftSection={<IconPill size={12} aria-hidden />}>
              {queuedRxCount} medicine{queuedRxCount === 1 ? "" : "s"} queued for Rx pad
            </Badge>
          )}
        </Group>
        <Group gap="xs" wrap="wrap">
          <Button
            tone="primary"
            size="xs"
            leftSection={<IconArrowDown size={14} aria-hidden />}
            onClick={scrollToCaseSheet}
          >
            {noteStatus === "Signed" ? "View in Case sheet" : "Review & sign in Case sheet"}
          </Button>
          {queuedRxCount > 0 && onOpenTab && (
            <Button
              tone="secondary"
              size="xs"
              rightSection={<IconArrowRight size={14} aria-hidden />}
              onClick={() => onOpenTab("prescriptions")}
            >
              Open Prescription pad ({queuedRxCount})
            </Button>
          )}
          {canConvert && (
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <Button
                  tone="tertiary"
                  size="xs"
                  leftSection={<IconSparkles size={14} aria-hidden />}
                  rightSection={<IconChevronDown size={13} aria-hidden />}
                >
                  Convert to note
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Create or append another note type</Menu.Label>
                {noteTypes.map((nt) => (
                  <Menu.Item
                    key={nt.code}
                    leftSection={<IconFileText size={14} />}
                    onClick={() => onConvertToNoteType?.(nt.code)}
                  >
                    {nt.name}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          )}
          <Button
            tone="tertiary"
            size="xs"
            leftSection={<IconMicrophone size={14} aria-hidden />}
            onClick={onContinueConversing}
          >
            Continue conversing
          </Button>
        </Group>
      </Box>
      {hasTranscript && (
        <Box>
          <Button
            tone="ghost"
            size="xs"
            leftSection={
              showTranscript ? (
                <IconChevronDown size={14} aria-hidden />
              ) : (
                <IconChevronRight size={14} aria-hidden />
              )
            }
            onClick={() => setShowTranscript((v) => !v)}
          >
            Original conversation transcript
          </Button>
          <Collapse expanded={showTranscript}>
            <Card withBorder padding="sm" mt={4}>
              <Text size="xs" c="dimmed" mb={4}>
                Verbatim original conversation preserved with this visit
              </Text>
              <Text
                size="sm"
                className={styles.transcript}
                data-testid="saved-dictation-transcript"
              >
                {session?.transcript}
              </Text>
            </Card>
          </Collapse>
        </Box>
      )}
    </Stack>
  );
}
