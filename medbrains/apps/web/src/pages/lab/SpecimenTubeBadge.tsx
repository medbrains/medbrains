import { Box, Group, Text } from "@mantine/core";
import { IconTestPipe } from "@tabler/icons-react";
import { Badge } from "@/components/ui";
import { ISO_6710_TUBES, type PrintColorSpec } from "@/components/ui/clinicalPrintPalette";
import styles from "./specimen-tube.module.scss";

type TubeKey = keyof typeof ISO_6710_TUBES;

const TUBE_RULES: readonly (readonly [TubeKey, RegExp])[] = [
  ["edta", /\b(edta|lavender|purple|whole[\s_-]*blood|cbc|hba1c|esr|hemogram)\b/i],
  ["citrate", /\b(citrate|blue|coag|pt|inr|aptt|d-?dimer|fibrinogen)\b/i],
  ["fluoride", /\b(fluoride|naf|oxalate|grey|gray|glucose|fbs|ppbs|rbs|ogtt|lactate)\b/i],
  ["heparin", /\b(heparin|green|abg|vbg|plasma|ammonia)\b/i],
  ["sst", /\b(sst|serum|gel|gold|yellow|lft|kft|rft|lipid|thyroid|tsh|electrolyte)\b/i],
  ["plain", /\b(plain|clot|red[\s_-]*top)\b/i],
];

/** Resolves a free-text specimen or sample type string to its ISO 6710 vacutainer cap spec. */
export function resolveIso6710Tube(sampleType?: string | null): PrintColorSpec | null {
  const value = sampleType?.trim();
  if (!value) return null;
  for (const [key, pattern] of TUBE_RULES) {
    if (pattern.test(value)) return ISO_6710_TUBES[key];
  }
  return null;
}

/**
 * ISO 6710 color-coded vacutainer cap badge with B&W-safe symbol for phlebotomy
 * and Lab workbench headers. Falls back to a neutral badge for non-tube specimens.
 */
export function SpecimenTubeBadge({ sampleType }: { sampleType?: string | null }) {
  const trimmed = sampleType?.trim();
  if (!trimmed) return null;

  const tube = resolveIso6710Tube(trimmed);
  if (!tube) {
    return (
      <Badge tone="neutral" size="xs" leftSection={<IconTestPipe size={16} />}>
        {trimmed}
      </Badge>
    );
  }

  return (
    <Box
      component="span"
      className={styles.tubeBadge}
      style={{
        borderColor: tube.border,
        backgroundColor: tube.fill,
        color: tube.ink,
      }}
      title={`${tube.label} — ${trimmed}`}
    >
      <Group gap={5} wrap="nowrap" component="span">
        <Box component="span" className={styles.capDot} style={{ backgroundColor: tube.border }} />
        <Text component="span" size="xs" fw={700} ff="monospace" c="inherit">
          {tube.symbol}
        </Text>
        <Text component="span" size="xs" fw={500} c="inherit">
          {tube.label}
        </Text>
      </Group>
    </Box>
  );
}
