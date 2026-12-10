import { Group, ScrollArea, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconMicroscope } from "@tabler/icons-react";
import { useMemo } from "react";
import type { BadgeTone } from "@/components/ui";
import { Alert, Badge, Card, Table } from "@/components/ui";
import {
  type AntibiogramCell,
  buildAntibiogramMatrix,
  buildBaselineAntibiogramPreview,
  CLSI_M39_MIN_ISOLATES,
  type CultureIsolateRow,
  computeCumulativeAntibiogram,
} from "./antibiogram-utils";

export interface AntibiogramPanelProps {
  /** Optional live verified culture isolate rows; falls back to CLSI surveillance preview when omitted. */
  isolates?: ReadonlyArray<CultureIsolateRow>;
}

/** Maps a `%S` value to a semantic MedBrains badge tone (`--mb-*` tokens). */
function susceptibilityTone(pct: number): BadgeTone {
  if (pct >= 80) return "success";
  if (pct >= 60) return "warning";
  return "danger";
}

/** Renders one organism × antibiotic `%S` heatmap cell with CLSI M39 low-sample indicator. */
function AntibiogramCellBadge({ cell }: { cell: AntibiogramCell | undefined }) {
  if (!cell) {
    return (
      <Text size="xs" c="dimmed">
        —
      </Text>
    );
  }
  return (
    <Group gap={4} wrap="nowrap">
      <Badge size="sm" tone={susceptibilityTone(cell.susceptiblePct)}>
        {cell.susceptiblePct.toFixed(1)}%
      </Badge>
      <Text size="xs" c="dimmed">
        n={cell.testedCount}
        {cell.lowConfidenceClsiM39 ? "*" : ""}
      </Text>
    </Group>
  );
}

/**
 * Cumulative Hospital Antibiogram heatmap (`MB-263`) following CLSI M39 first-isolate rules.
 * Highlights `%S` tiers using semantic `--mb-*` badges and surfaces `n < 30` reliability warnings.
 */
export function AntibiogramPanel({ isolates }: AntibiogramPanelProps) {
  const isPreview = !isolates || isolates.length === 0;
  const cells = useMemo(
    () => (isPreview ? buildBaselineAntibiogramPreview() : computeCumulativeAntibiogram(isolates)),
    [isolates, isPreview],
  );
  const matrix = useMemo(() => buildAntibiogramMatrix(cells), [cells]);

  return (
    <Stack gap="sm">
      <Group justify="space-between" wrap="wrap">
        <Group gap="xs">
          <IconMicroscope size={18} aria-hidden />
          <Text fw={600} size="sm">
            Cumulative Antibiogram (CLSI M39 First-Isolate %S)
          </Text>
        </Group>
        <Group gap="xs" wrap="wrap">
          <Badge size="xs" tone="success">
            &ge;80% Susceptible
          </Badge>
          <Badge size="xs" tone="warning">
            60-79% Caution
          </Badge>
          <Badge size="xs" tone="danger">
            &lt;60% High Resistance
          </Badge>
          {isPreview && (
            <Badge size="xs" tone="neutral">
              Reference Preview
            </Badge>
          )}
        </Group>
      </Group>

      {matrix.lowConfidenceCells > 0 && (
        <Alert
          tone="warning"
          icon={<IconAlertTriangle size={16} />}
          title={`CLSI M39 low sample warning (n < ${CLSI_M39_MIN_ISOLATES})`}
        >
          {matrix.lowConfidenceCells} organism–antibiotic pair(s) marked with * have fewer than{" "}
          {CLSI_M39_MIN_ISOLATES} deduplicated first isolates. Interpret percentages with caution
          when guiding empiric antimicrobial therapy.
        </Alert>
      )}

      <Card padding="md">
        <ScrollArea>
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Organism</Table.Th>
                {matrix.antibiotics.map((abx) => (
                  <Table.Th key={abx}>{abx}</Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {matrix.organisms.map((org) => (
                <Table.Tr key={org}>
                  <Table.Td>
                    <Text size="sm" fw={600} fs="italic">
                      {org}
                    </Text>
                  </Table.Td>
                  {matrix.antibiotics.map((abx) => (
                    <Table.Td key={`${org}-${abx}`}>
                      <AntibiogramCellBadge cell={matrix.cellMap.get(`${org}\0${abx}`)} />
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea>
      </Card>
    </Stack>
  );
}
