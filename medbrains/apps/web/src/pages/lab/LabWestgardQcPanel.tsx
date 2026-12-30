import { Group, NumberInput, SimpleGrid, Stack, Text } from "@mantine/core";
import type { LabQcResult, LabReagentLot } from "@medbrains/types";
import { IconAlertOctagon, IconShieldCheck } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { BadgeTone } from "@/components/ui";
import { Alert, Badge, Card, Table } from "@/components/ui";
import { labService } from "@/services/lab.service";
import {
  computeSixSigmaMetric,
  evaluateWestgardMultirules,
  type QcPoint,
  type SixSigmaGrade,
  type WestgardEvaluation,
} from "./westgard-six-sigma";

interface LotWestgardSummary {
  lotId: string;
  lotLabel: string;
  levelsTested: string[];
  pointCount: number;
  evaluation: WestgardEvaluation;
}

const SIGMA_BADGE_MAP: Record<SixSigmaGrade, { label: string; tone: BadgeTone }> = {
  world_class: { label: "World Class (>=6σ)", tone: "success" },
  excellent: { label: "Excellent (5-6σ)", tone: "success" },
  good: { label: "Good (4-5σ)", tone: "primary" },
  marginal: { label: "Marginal (3-4σ)", tone: "warning" },
  unacceptable: { label: "Unacceptable (<3σ)", tone: "danger" },
};

/** Parses a control level label (`L1`, `L2`, `L3`) into a numeric Westgard level. */
function parseControlLevel(raw: string): 1 | 2 | 3 {
  if (raw.includes("3")) return 3;
  if (raw.includes("2")) return 2;
  return 1;
}

/** Groups chronological QC runs per reagent lot and evaluates cross-level Westgard rules. */
function summarizeLots(qcResults: LabQcResult[], lots: LabReagentLot[]): LotWestgardSummary[] {
  const lotNames = new Map(lots.map((l) => [l.id, `${l.reagent_name} · ${l.lot_number}`]));
  const grouped = new Map<string, LabQcResult[]>();

  for (const row of qcResults) {
    if (row.observed_value == null || row.target_mean == null || row.target_sd == null) continue;
    const list = grouped.get(row.lot_id) ?? [];
    list.push(row);
    grouped.set(row.lot_id, list);
  }

  const summaries: LotWestgardSummary[] = [];
  for (const [lotId, rows] of grouped.entries()) {
    const ordered = [...rows].sort((a, b) => (a.run_date ?? "").localeCompare(b.run_date ?? ""));
    const points: QcPoint[] = ordered.map((r) => ({
      level: parseControlLevel(r.level),
      value: Number(r.observed_value),
      mean: Number(r.target_mean),
      sd: Number(r.target_sd),
    }));
    const levelsTested = [...new Set(ordered.map((r) => r.level))].sort((a, b) =>
      a.localeCompare(b),
    );
    summaries.push({
      lotId,
      lotLabel: lotNames.get(lotId) ?? lotId.slice(0, 8),
      levelsTested,
      pointCount: points.length,
      evaluation: evaluateWestgardMultirules(points),
    });
  }
  return summaries;
}

/** Interactive Six Sigma analyte quality metric card (`(TEa% - |Bias%|) / CV%`). */
function SixSigmaEvaluatorCard() {
  const [teaPct, setTeaPct] = useState<number | string>(10);
  const [biasPct, setBiasPct] = useState<number | string>(1.2);
  const [cvPct, setCvPct] = useState<number | string>(1.4);

  const result = useMemo(
    () => computeSixSigmaMetric(Number(teaPct), Number(biasPct), Number(cvPct)),
    [teaPct, biasPct, cvPct],
  );
  const badge = result ? SIGMA_BADGE_MAP[result.grade] : null;

  return (
    <Card padding="md">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap">
          <Text fw={600} size="sm">
            Six Sigma Analyte Quality Metric
          </Text>
          {result && badge ? (
            <Badge tone={badge.tone} size="sm">
              {result.sigma.toFixed(2)}σ · {badge.label}
            </Badge>
          ) : (
            <Badge tone="neutral" size="sm">
              Enter CV% &gt; 0
            </Badge>
          )}
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="xs">
          <NumberInput
            size="xs"
            label="TEa (%)"
            value={teaPct}
            onChange={setTeaPct}
            min={0.1}
            decimalScale={2}
          />
          <NumberInput
            size="xs"
            label="Bias (%)"
            value={biasPct}
            onChange={setBiasPct}
            decimalScale={2}
          />
          <NumberInput
            size="xs"
            label="CV (%)"
            value={cvPct}
            onChange={setCvPct}
            min={0.01}
            decimalScale={2}
          />
        </SimpleGrid>
      </Stack>
    </Card>
  );
}

/**
 * Displays cross-level Westgard multirule alerts (`2_2s`, `R_4s`, `4_1s`, `10x`),
 * a patient release lock banner when any rejecting rule fires, and a Six Sigma score card.
 */
export function LabWestgardQcPanel() {
  const qcQuery = useQuery({
    queryKey: ["lab-qc-results"],
    queryFn: () => labService.listQcResults(),
  });
  const lotsQuery = useQuery({
    queryKey: ["lab-reagent-lots"],
    queryFn: () => labService.listReagentLots(),
  });
  const qcResults = Array.isArray(qcQuery.data) ? qcQuery.data : [];
  const lots = Array.isArray(lotsQuery.data) ? lotsQuery.data : [];

  const summaries = useMemo(() => summarizeLots(qcResults, lots), [qcResults, lots]);
  const lockedLots = summaries.filter((s) => s.evaluation.lockPatientRelease);

  if (qcQuery.isError || lotsQuery.isError) {
    return (
      <Alert tone="danger" title="Could not load Westgard QC status">
        Do not assume reagent lots are in control; retry or verify directly on the analyzer.
      </Alert>
    );
  }

  return (
    <Stack gap="sm">
      {lockedLots.length > 0 ? (
        <Alert
          tone="danger"
          icon={<IconAlertOctagon size={20} />}
          title={`Patient release locked on ${lockedLots.length} reagent lot(s)`}
        >
          Westgard rejection rule triggered (
          {lockedLots
            .map((l) => `${l.lotLabel}: ${l.evaluation.triggeredRules.join(", ")}`)
            .join(" · ")}
          ). Verify control recovery and supervisor sign-off before releasing patient results.
        </Alert>
      ) : (
        <Alert
          tone="success"
          icon={<IconShieldCheck size={20} />}
          title="Cross-level IQC in control"
        >
          No Westgard rejection rules (1_3s, 2_2s, R_4s, 4_1s, 10x) active across monitored reagent
          lots.
        </Alert>
      )}

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="sm">
        <Card padding="md">
          <Stack gap="xs">
            <Text fw={600} size="sm">
              Westgard Cross-Level Evaluation
            </Text>
            {summaries.length === 0 ? (
              <Text size="xs" c="dimmed">
                Record QC runs with target mean and SD to evaluate multi-level Westgard rules.
              </Text>
            ) : (
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Reagent Lot</Table.Th>
                    <Table.Th>Levels</Table.Th>
                    <Table.Th>Triggered Rules</Table.Th>
                    <Table.Th>Release Gate</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {summaries.map((item) => (
                    <Table.Tr key={item.lotId}>
                      <Table.Td>{item.lotLabel}</Table.Td>
                      <Table.Td>{item.levelsTested.join(", ")}</Table.Td>
                      <Table.Td>
                        {item.evaluation.triggeredRules.length > 0 ? (
                          <Badge
                            size="xs"
                            tone={item.evaluation.lockPatientRelease ? "danger" : "warning"}
                          >
                            {item.evaluation.triggeredRules.join(", ")}
                          </Badge>
                        ) : (
                          <Badge size="xs" tone="success">
                            In control
                          </Badge>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Badge
                          size="xs"
                          tone={item.evaluation.lockPatientRelease ? "danger" : "success"}
                        >
                          {item.evaluation.lockPatientRelease ? "LOCKED" : "OPEN"}
                        </Badge>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )}
          </Stack>
        </Card>

        <SixSigmaEvaluatorCard />
      </SimpleGrid>
    </Stack>
  );
}
