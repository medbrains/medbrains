import { Box, Group, Select, Stack, Text, TextInput } from "@mantine/core";
import type { LabTestDefaults, ResultInput } from "@medbrains/types";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { Badge, Button, IconButton } from "@/components/ui";
import { suggestLabResultFlag } from "./lab-result-flag";
import styles from "./lab-workbench.module.scss";
import { flagColors, toLabResultFlag } from "./shared";

/** One editable result row in the fast inline Lab Bench result entry grid. */
export type LabResultDraftRow = ResultInput & { rowId: string };

const FLAG_OPTIONS = ["normal", "low", "high", "critical_low", "critical_high", "abnormal"];

/** Merges single-analyte catalog defaults into an untouched initial row on deep-link arrival. */
function hydrateRow(row: LabResultDraftRow, test?: LabTestDefaults | null): LabResultDraftRow {
  if (!test || row.parameter_name || row.unit || row.normal_range) return row;
  const rawU = test.unit?.trim();
  const rawR = test.normal_range?.trim();
  const unit = rawU && !/^(?:--?|see\b)/i.test(rawU) ? rawU : undefined;
  const normal_range = rawR && !/^(?:--?|see\b)/i.test(rawR) ? rawR : undefined;
  return unit || normal_range
    ? { ...row, parameter_name: test.name ?? "", unit, normal_range }
    : row;
}

/** Handles Enter (add row) and Cmd/Ctrl+Enter (submit) in the result value input. */
function onValueKey(
  e: React.KeyboardEvent<HTMLInputElement>,
  isLast: boolean,
  onAdd: () => void,
  onSubmit: () => void,
) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  if (e.metaKey || e.ctrlKey) onSubmit();
  else if (isLast) onAdd();
}

/** Single row editor with live range auto-flagging and Enter-to-add keyboard flow. */
function ResultRowEditor(p: {
  ri: LabResultDraftRow;
  first: boolean;
  last: boolean;
  canRemove: boolean;
  onPatch: (c: Partial<LabResultDraftRow>) => void;
  onAdd: () => void;
  onRemove: () => void;
  onSubmit: () => void;
}) {
  const { t } = useTranslation("lab");
  const { ri, first, last, canRemove, onPatch, onAdd, onRemove, onSubmit } = p;
  return (
    <Group align="flex-end" gap="xs" wrap="nowrap">
      <TextInput
        style={{ flex: 1.4 }}
        size="xs"
        label={first ? t("parameter") : undefined}
        aria-label={t("parameter")}
        placeholder="Haemoglobin"
        value={ri.parameter_name}
        onChange={(e) => onPatch({ parameter_name: e.currentTarget.value })}
      />
      <TextInput
        style={{ flex: 1 }}
        size="xs"
        label={first ? t("value") : undefined}
        aria-label={t("value")}
        placeholder="13.4"
        value={ri.value}
        onChange={(e) => {
          const value = e.currentTarget.value;
          const flag = suggestLabResultFlag(value, ri.normal_range);
          onPatch({ value, ...(flag ? { flag } : {}) });
        }}
        onKeyDown={(e) => onValueKey(e, last, onAdd, onSubmit)}
      />
      <TextInput
        style={{ flex: 0.7 }}
        size="xs"
        label={first ? t("unit") : undefined}
        aria-label={t("unit")}
        placeholder="g/dL"
        value={ri.unit ?? ""}
        onChange={(e) => onPatch({ unit: e.currentTarget.value || undefined })}
      />
      <TextInput
        style={{ flex: 1 }}
        size="xs"
        label={first ? "Reference range" : undefined}
        aria-label="Reference range"
        placeholder="13.0-17.0"
        value={ri.normal_range ?? ""}
        onChange={(e) => {
          const normal_range = e.currentTarget.value || undefined;
          const flag = suggestLabResultFlag(ri.value, normal_range);
          onPatch({ normal_range, ...(flag ? { flag } : {}) });
        }}
      />
      <Select
        style={{ flex: 1 }}
        size="xs"
        label={first ? t("flag") : undefined}
        aria-label={t("flag")}
        placeholder="Auto"
        data={FLAG_OPTIONS}
        clearable
        value={ri.flag ?? null}
        onChange={(v) => onPatch({ flag: toLabResultFlag(v) })}
      />
      {ri.flag && (
        <Badge size="xs" tone={flagColors[ri.flag] ?? "neutral"} mb={4}>
          {ri.flag.replace(/_/g, " ")}
        </Badge>
      )}
      {canRemove && (
        <IconButton size="xs" tone="danger" aria-label="Remove result row" onClick={onRemove}>
          <IconTrash size={16} />
        </IconButton>
      )}
    </Group>
  );
}

/** Keyboard-first inline Lab result entry grid with live reference-range auto-flagging. */
export function LabResultEntryGrid({
  rows,
  test,
  pending,
  onChangeRows,
  onAddRow,
  onSubmit,
}: {
  rows: LabResultDraftRow[];
  test?: LabTestDefaults | null;
  pending: boolean;
  onChangeRows: (updater: (rows: LabResultDraftRow[]) => LabResultDraftRow[]) => void;
  onAddRow: () => void;
  onSubmit: () => void;
}) {
  /** Applies a partial field edit onto one row after hydrating catalog defaults. */
  const patchRow = (idx: number, change: Partial<LabResultDraftRow>) =>
    onChangeRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...hydrateRow(row, test), ...change } : row)),
    );

  /** Removes one editable row while keeping at least one row open. */
  const removeRow = (idx: number) =>
    onChangeRows((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));

  return (
    <Box className={styles.subPanel}>
      <Stack gap="xs">
        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Text size="xs" fw={700} c="dimmed" ff="monospace">
            FAST RESULT ENTRY · LIVE RANGE AUTO-FLAG · PRESS ENTER FOR NEXT ROW
          </Text>
          <Badge
            size="xs"
            tone="neutral"
          >{`${rows.length} row${rows.length === 1 ? "" : "s"}`}</Badge>
        </Group>
        {rows.map((raw, idx) => (
          <ResultRowEditor
            key={raw.rowId}
            ri={idx === 0 ? hydrateRow(raw, test) : raw}
            first={idx === 0}
            last={idx === rows.length - 1}
            canRemove={rows.length > 1}
            onPatch={(c) => patchRow(idx, c)}
            onAdd={onAddRow}
            onRemove={() => removeRow(idx)}
            onSubmit={onSubmit}
          />
        ))}
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Button
            tone="secondary"
            size="xs"
            leftSection={<IconPlus size={16} />}
            onClick={onAddRow}
          >
            Add Row
          </Button>
          <Button tone="primary" size="xs" onClick={onSubmit} loading={pending}>
            Save Results
          </Button>
        </Group>
      </Stack>
    </Box>
  );
}
