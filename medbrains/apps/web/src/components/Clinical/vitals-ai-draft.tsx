import { Group, Stack } from "@mantine/core";
import type { LocaleConfig } from "@medbrains/types";
import { IconBolt, IconCircleCheck } from "@tabler/icons-react";
import { useState } from "react";
import { AiIntakeBar } from "@/components/ai/AiIntakeBar";
import { Badge, Button, Card, Input } from "@/components/ui";
import {
  computeNews2,
  normalBaselineVitals,
  parseQuickVitals,
  type VitalValues,
} from "./vitals-quick-parse";

type VitalUnits = Pick<LocaleConfig, "temperature_unit" | "weight_unit" | "height_unit">;

const DIRECT_MAP: ReadonlyArray<[string, string]> = [
  ["bp_systolic", "systolic_bp"],
  ["bp_diastolic", "diastolic_bp"],
  ["pulse", "pulse"],
  ["spo2", "spo2"],
  ["respiratory_rate", "respiratory_rate"],
];

/** Extracts a finite numeric value from an AI draft field. */
function finiteNum(draft: Record<string, unknown>, key: string): number | undefined {
  const v = draft[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** Converts AI-extracted metric vitals draft into the hospital's display unit patch. */
export function vitalsDraftToPatch(
  draft: Record<string, unknown>,
  locale: VitalUnits,
): { patch: VitalValues; notes?: string } {
  const patch: VitalValues = {};
  for (const [src, dst] of DIRECT_MAP) {
    const val = finiteNum(draft, src);
    if (val !== undefined) patch[dst] = val;
  }
  const tempC = finiteNum(draft, "temperature_c");
  if (tempC !== undefined) {
    patch.temperature =
      locale.temperature_unit === "fahrenheit"
        ? Math.round(((tempC * 9) / 5 + 32) * 10) / 10
        : tempC;
  }
  const wtKg = finiteNum(draft, "weight_kg");
  if (wtKg !== undefined) {
    patch.weight = locale.weight_unit === "lbs" ? Math.round(wtKg * 2.20462 * 10) / 10 : wtKg;
  }
  const htCm = finiteNum(draft, "height_cm");
  if (htCm !== undefined) {
    patch.height = locale.height_unit === "in" ? Math.round((htCm / 2.54) * 10) / 10 : htCm;
  }
  const notes =
    typeof draft.notes === "string" && draft.notes.trim() ? draft.notes.trim() : undefined;
  return { patch, notes };
}

/**
 * Stitch-designed fast vitals toolbar: live NEWS2 badge, 1-line keyboard quick-entry
 * parser (works offline & without AI), 1-click normal baseline, and AI-gated Hindi fill.
 */
export function VitalsAiDraftBar({
  locale,
  values,
  onPatch,
  onNotes,
}: {
  locale: VitalUnits;
  values?: VitalValues;
  onPatch: (patch: VitalValues) => void;
  onNotes: (notes: string) => void;
}) {
  const [quick, setQuick] = useState("");
  const tempUnit = locale.temperature_unit === "celsius" ? "C" : "F";
  const news2 = values ? computeNews2(values, tempUnit) : null;

  /** Parses quick-entry text into numeric vitals and patches the form. */
  const applyQuick = () => {
    const parsed = parseQuickVitals(quick, tempUnit);
    if (Object.keys(parsed).length > 0) {
      onPatch(parsed);
      setQuick("");
    }
  };

  return (
    <Stack gap="xs">
      <Card withBorder padding="xs">
        <Group gap="xs" wrap="wrap" align="center">
          <Input
            style={{ flex: 1, minWidth: 220 }}
            size="xs"
            leftSection={<IconBolt size={14} />}
            aria-label="Quick vitals entry"
            placeholder="Quick entry: 120/80 76 98.6 99 16  or  bp 130/80 hr 88 temp 101.2 spo2 97"
            value={quick}
            onChange={(e) => setQuick(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyQuick();
              }
            }}
          />
          <Button size="xs" tone="secondary" onClick={applyQuick} disabled={!quick.trim()}>
            Parse
          </Button>
          <Button
            size="xs"
            tone="secondary"
            leftSection={<IconCircleCheck size={14} />}
            onClick={() => onPatch(normalBaselineVitals(tempUnit))}
          >
            Fill normal baseline
          </Button>
          {news2 && (
            <Badge size="sm" tone={news2.tone}>
              {news2.label}
            </Badge>
          )}
        </Group>
      </Card>
      <AiIntakeBar
        kind="vitals"
        placeholder="e.g. बीपी 130/80, पल्स 88, बुखार 101.2 F, SpO2 98%, वजन 68 kg"
        onDraft={(draft) => {
          const { patch, notes } = vitalsDraftToPatch(draft, locale);
          if (Object.keys(patch).length > 0) onPatch(patch);
          if (notes) onNotes(notes);
        }}
      />
    </Stack>
  );
}
