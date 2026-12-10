import { Box, Group, Stack, Tabs, Text } from "@mantine/core";
import { useMediaQuery, useWindowEvent } from "@mantine/hooks";
import type { NoteSection } from "@medbrains/types";
import { useRef, useState } from "react";
import { AiLabel, RichTextEditor } from "@/components/ui";
import styles from "../soap-notes.module.scss";
import { AiDraftInsert } from "./AiDraftInsert";
import { DotPhraseBar } from "./DotPhraseBar";
import { expandDotPhraseInText, loadDotPhrases } from "./dot-phrases";
import { hasVisibleText } from "./section-summary";
import { soapHeading } from "./soap-heading";

/** From this width the sections sit in tabs; below it they stack in one column. */
const WIDE_SCREEN = "(min-width: 75em)";
/** Writing room per section: taller in a tab, where only one shows at a time, yet
 *  short enough that Sign stays on a 1366×768 screen. The editor grows as it fills. */
const TAB_EDITOR_HEIGHT = 160;
const STACKED_EDITOR_HEIGHT = 120;

interface SoapWriterProps {
  /** The typed sections, in the note type's order. */
  sections: NoteSection[];
  /** Whose note this is: AI drafts are only offered for this patient. */
  patientId: string;
  onChange: (code: string, html: string) => void;
  /** The author accepted an AI draft into a section. */
  onAcceptAi: (code: string, html: string) => void;
  /** Ctrl+Enter: save the draft now rather than after the typing pause. */
  onSaveNow: () => void;
}

/** Puts the caret in a section's editor, after Alt+number brought it forward. */
function focusSection(root: HTMLElement | null, code: string) {
  requestAnimationFrame(() =>
    root?.querySelector<HTMLElement>(`[data-soap="${code}"] [contenteditable="true"]`)?.focus(),
  );
}

/** One section to write in: its full heading, AI controls, and a growing editor. */
function SectionField({
  section,
  minHeight,
  ...props
}: Omit<SoapWriterProps, "sections"> & { section: NoteSection; minHeight: number }) {
  const heading = soapHeading(section.code, section.title);
  return (
    <Box data-soap={section.code}>
      <Group gap="xs" mb={6}>
        <Text fw={600}>{heading}</Text>
        {section.ai_assisted && (
          <AiLabel size="xs" text="assisted" aria-label={`${heading} includes accepted AI text`} />
        )}
        <AiDraftInsert
          sectionTitle={section.title}
          patientId={props.patientId}
          onAccept={(html) => props.onAcceptAi(section.code, html)}
        />
        <DotPhraseBar
          onInsert={(snippet) =>
            props.onChange(section.code, section.text ? `${section.text}${snippet}` : snippet)
          }
        />
      </Group>
      <RichTextEditor
        ariaLabel={heading}
        value={section.text}
        onChange={(html) => {
          const { expanded, text } = expandDotPhraseInText(html, loadDotPhrases());
          props.onChange(section.code, expanded ? text : html);
        }}
        minHeight={minHeight}
        toolbar="compact"
      />
    </Box>
  );
}

/**
 * The SOAP sections to write in. On a large screen, one tab per section under
 * its full name with "Written" or "Empty" beside it; on a tablet or laptop, the
 * sections stacked in one column. Alt+1…4 jumps to a section either way, and
 * Ctrl+Enter saves.
 */
export function SoapWriter({ sections, ...props }: SoapWriterProps) {
  const wide = useMediaQuery(WIDE_SCREEN);
  const [active, setActive] = useState<string | null>(sections[0]?.code ?? null);
  const root = useRef<HTMLDivElement>(null);

  // Captured ahead of the editor, so Ctrl+Enter saves instead of breaking the line.
  useWindowEvent(
    "keydown",
    (event) => {
      if (!root.current?.contains(event.target as Node)) return;
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.stopPropagation();
        props.onSaveNow();
        return;
      }
      const target = event.altKey && sections[Number(event.code.replace("Digit", "")) - 1];
      if (!target) return;
      event.preventDefault();
      setActive(target.code);
      focusSection(root.current, target.code);
    },
    { capture: true },
  );

  if (!wide) {
    return (
      <Stack gap="sm" ref={root}>
        {sections.map((section) => (
          <Box key={section.code} className={styles.soapSection}>
            <SectionField section={section} minHeight={STACKED_EDITOR_HEIGHT} {...props} />
          </Box>
        ))}
      </Stack>
    );
  }
  return (
    <Tabs value={active} onChange={setActive} ref={root} keepMounted>
      <Tabs.List grow aria-label="Note sections">
        {sections.map((section, index) => (
          <Tabs.Tab key={section.code} value={section.code} aria-keyshortcuts={`Alt+${index + 1}`}>
            <Stack gap={0} align="center">
              <Text fw={600}>{section.title}</Text>
              <Text size="xs" c="dimmed">
                {hasVisibleText(section.text) ? "Written" : "Empty"}
              </Text>
            </Stack>
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {sections.map((section) => (
        <Tabs.Panel key={section.code} value={section.code} pt="sm">
          <SectionField section={section} minHeight={TAB_EDITOR_HEIGHT} {...props} />
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}
