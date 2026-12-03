import { Accordion, Group, Loader, SimpleGrid, Stack, Text } from "@mantine/core";
import { useFieldAccess } from "@medbrains/stores";
import type { PatientConsultationHistoryRow } from "@medbrains/types";
import { fieldAccessText } from "@medbrains/utils";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Alert, Badge, Button, Card } from "@/components/ui";
import { htmlToPlainText } from "@/lib/text-shape";
import { opdService } from "@/services/opd.service";
import styles from "./soap-notes.module.scss";
import { SOAP_SECTIONS, type SoapSectionKey } from "./soap-sections";

/** The visit's status in words, so a badge never speaks by colour alone. */
const VISIT_STATUS = {
  completed: { label: "Visit completed", tone: "success" },
  in_progress: { label: "Visit open", tone: "warning" },
  open: { label: "Visit open", tone: "warning" },
  cancelled: { label: "Visit cancelled", tone: "neutral" },
} as const;

function textValue(value: string | null | undefined): string {
  if (!value) return "";
  // Notes are rich-text HTML: parsed, not tag-stripped by regex, for plain-text previews.
  return htmlToPlainText(value);
}

function formatEncounterDate(value: string | null | undefined): string {
  if (!value) return "No date";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString([], {
    dateStyle: "medium",
  });
}

function getHistorySectionValue(note: PatientConsultationHistoryRow, key: SoapSectionKey): string {
  if (key === "chief_complaint") return textValue(note.chief_complaint);
  if (key === "examination") return textValue(note.examination);
  if (key === "history") return textValue(note.history);
  return textValue(note.plan);
}

function noteTitle(note: PatientConsultationHistoryRow): string {
  return `${note.encounter_type.toUpperCase()} visit - ${formatEncounterDate(note.encounter_date)}`;
}

function noteSubtitle(note: PatientConsultationHistoryRow): string {
  return [note.department_name, note.doctor_name ? `Dr. ${note.doctor_name}` : null]
    .filter(Boolean)
    .join(" - ");
}

/** One earlier visit's four SOAP parts, each a headed paragraph; an empty part says so. */
function EarlierNoteBody({ note, mask }: { note: PatientConsultationHistoryRow; mask: Mask }) {
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md" verticalSpacing="sm">
      {SOAP_SECTIONS.map(({ key, heading }) => {
        const text = getHistorySectionValue(note, key).trim();
        return (
          <Stack key={key} gap={2}>
            <Text size="sm" fw={700}>
              {heading}
            </Text>
            <Text size="sm" c={text ? undefined : "dimmed"} style={{ whiteSpace: "pre-wrap" }}>
              {text ? mask(text) : "Not recorded"}
            </Text>
          </Stack>
        );
      })}
    </SimpleGrid>
  );
}

type Mask = (value: string) => string;

/** The earlier visits as cards: the newest open, older ones folded under their date line. */
function EarlierNoteList({ notes, mask }: { notes: PatientConsultationHistoryRow[]; mask: Mask }) {
  return (
    <Accordion
      multiple
      variant="separated"
      classNames={{ item: styles.earlierNote }}
      defaultValue={notes.slice(0, 1).map((note) => note.id)}
    >
      {notes.map((note) => (
        <Accordion.Item key={note.id} value={note.id}>
          <Accordion.Control>
            <Group justify="space-between" gap="xs">
              <Stack gap={0}>
                <Text size="sm" fw={700}>
                  {noteTitle(note)}
                </Text>
                <Text size="xs" c="dimmed">
                  {noteSubtitle(note)}
                </Text>
              </Stack>
              <Badge size="sm" tone={VISIT_STATUS[note.status].tone}>
                {VISIT_STATUS[note.status].label}
              </Badge>
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            <EarlierNoteBody note={note} mask={mask} />
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  );
}

/**
 * The patient's earlier visits, newest first, each a card with its four SOAP
 * parts under full headings; the visit on screen is on the case sheet above.
 * A failed load says so: it never reads as "no earlier notes".
 */
export function SoapTimeline(props: { patientId: string; encounterId: string }) {
  const { patientId, encounterId } = props;
  const access = useFieldAccess("opd.soap_note");
  const history = useQuery({
    queryKey: ["patient-consultations", patientId],
    queryFn: () => opdService.listPatientConsultations(patientId),
    enabled: patientId.length > 0 && access !== "hidden",
    staleTime: 60_000,
  });
  const notes = useMemo(() => {
    if (!history.data) return [];
    return history.data
      .filter((note) => note.encounter_id !== encounterId)
      .sort((a, b) => b.encounter_date.localeCompare(a.encounter_date));
  }, [history.data, encounterId]);
  if (access === "hidden") return null;

  return (
    <Card withBorder padding="md">
      <Stack gap="sm">
        <Text fw={700}>Earlier notes</Text>
        {history.isLoading && <Loader size="xs" aria-label="Loading earlier notes" />}
        {history.isError && (
          <Alert tone="danger" title="Earlier notes could not be loaded">
            <Text size="sm">
              This is not the same as no notes. Try again; if it keeps failing, tell IT.
            </Text>
            <Button tone="tertiary" size="xs" mt="xs" onClick={() => void history.refetch()}>
              Try again
            </Button>
          </Alert>
        )}
        {history.isSuccess && notes.length === 0 && (
          <Text size="sm" c="dimmed">
            No earlier notes for this patient.
          </Text>
        )}
        {notes.length > 0 && (
          <EarlierNoteList notes={notes} mask={(value) => fieldAccessText(access, value)} />
        )}
      </Stack>
    </Card>
  );
}
