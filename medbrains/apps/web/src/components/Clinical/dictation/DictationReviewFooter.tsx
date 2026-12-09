import { Group, Select, Text } from "@mantine/core";
import type { NoteType } from "@medbrains/types";
import { Button } from "@/components/ui";

interface DictationReviewFooterProps {
  noteTypeCode: string;
  noteTypeName: string;
  noteTypes: NoteType[];
  hasOpenDraft: boolean;
  saveMode: "append" | "new";
  undecided: number;
  saving: boolean;
  onChangeNoteType: (code: string) => void;
  onChangeSaveMode: (mode: "append" | "new") => void;
  onRejectAll: () => void;
  onSave: () => void;
}

/** Footer bar for choosing target note destination and saving or rejecting the reviewed draft. */
export function DictationReviewFooter({
  noteTypeCode,
  noteTypeName,
  noteTypes,
  hasOpenDraft,
  saveMode,
  undecided,
  saving,
  onChangeNoteType,
  onChangeSaveMode,
  onRejectAll,
  onSave,
}: DictationReviewFooterProps) {
  return (
    <Group justify="space-between" align="flex-end" wrap="wrap" gap="sm">
      <Group gap="xs" align="flex-end" wrap="wrap">
        {noteTypes.length > 1 && (
          <Select
            label="Save into note type"
            size="xs"
            w={210}
            value={noteTypeCode}
            data={noteTypes.map((nt) => ({ value: nt.code, label: nt.name }))}
            onChange={(val) => val && onChangeNoteType(val)}
          />
        )}
        {hasOpenDraft && (
          <Select
            label="Destination"
            size="xs"
            w={195}
            value={saveMode}
            data={[
              { value: "append", label: "Append to open draft" },
              { value: "new", label: "Create new draft note" },
            ]}
            onChange={(val) => val && onChangeSaveMode(val === "new" ? "new" : "append")}
          />
        )}
        <Text size="xs" c="dimmed" pb={6} aria-live="polite">
          {undecided > 0
            ? `${undecided} suggestion${undecided === 1 ? "" : "s"} still to accept or reject`
            : `Ready to save into ${noteTypeName}`}
        </Text>
      </Group>
      <Group gap="xs">
        <Button tone="ghost" size="xs" disabled={saving} onClick={onRejectAll}>
          Reject all
        </Button>
        <Button tone="primary" size="xs" loading={saving} disabled={undecided > 0} onClick={onSave}>
          Save to note
        </Button>
      </Group>
    </Group>
  );
}
