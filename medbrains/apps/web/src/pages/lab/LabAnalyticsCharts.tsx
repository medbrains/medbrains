import { BarChart, LineChart } from "@mantine/charts";
import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Badge, Card } from "@/components/ui";
import { labService } from "@/services/lab.service";
import {
  type AnalyteSigmaInput,
  type AnalyteSigmaRow,
  buildLeveyJenningsZSeries,
  buildRejectionPareto,
  computeTatSummary,
  evaluateAnalyteSixSigma,
  type LeveyJenningsZPoint,
  type RejectionParetoRow,
  type TatSummaryMetrics,
} from "./lab-analytics.utils";

const CORE_ANALYTE_SIGMA_BASELINES: ReadonlyArray<AnalyteSigmaInput> = [
  { analyte: "Glucose", teaPct: 10, biasPct: 1.1, cvPct: 1.4 },
  { analyte: "Creatinine", teaPct: 15, biasPct: 2.0, cvPct: 2.2 },
  { analyte: "Potassium", teaPct: 5.8, biasPct: 0.9, cvPct: 1.1 },
  { analyte: "ALT", teaPct: 20, biasPct: 2.4, cvPct: 3.1 },
  { analyte: "Sodium", teaPct: 4.0, biasPct: 1.2, cvPct: 1.1 },
];

const BASELINE_REJECTION_SAMPLE: ReadonlyArray<string> = [
  "[HEM] Hemolyzed",
  "[HEM] Hemolyzed",
  "[HEM] Hemolyzed",
  "[CLT] Clotted",
  "[CLT] Clotted",
  "[QNS] QNS",
  "[WTB] Wrong Tube",
  "[DLT] Delayed Transport",
];

const LJ_REF_LINES = [
  { y: 0, color: "blue.6", label: "0SD" },
  { y: 2, color: "yellow.6", label: "+2SD" },
  { y: -2, color: "yellow.6", label: "-2SD" },
  { y: 3, color: "red.6", label: "+3SD" },
  { y: -3, color: "red.6", label: "-3SD" },
];

/** Renders a compact KPI metric card inside the Lab Analytics Suite. */
function AnalyticsKpiCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card padding="md">
      <Stack gap={2}>
        <Text size="xs" c="dimmed" fw={600}>
          {label}
        </Text>
        <Text size="xl" fw={700}>
          {value}
        </Text>
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      </Stack>
    </Card>
  );
}

/** Renders the TAT bar chart and Levey-Jennings Z-score trend chart side by side. */
function TatAndLjRow({
  tatSummary,
  ljSeries,
}: {
  tatSummary: TatSummaryMetrics;
  ljSeries: LeveyJenningsZPoint[];
}) {
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="sm">
      <Card padding="md">
        <Stack gap="xs">
          <Text fw={600} size="sm">
            Turnaround Time by Assay (Avg vs P95 minutes)
          </Text>
          {tatSummary.chartRows.length > 0 ? (
            <BarChart
              h={240}
              data={tatSummary.chartRows}
              dataKey="testName"
              series={[
                { name: "avgMinutes", label: "Avg TAT", color: "blue.6" },
                { name: "p95Minutes", label: "P95 TAT", color: "orange.6" },
              ]}
              withLegend
            />
          ) : (
            <Text size="xs" c="dimmed">
              Complete lab orders to populate turnaround time charts.
            </Text>
          )}
        </Stack>
      </Card>
      <Card padding="md">
        <Stack gap="xs">
          <Text fw={600} size="sm">
            Levey-Jennings Z-Score Trend (Last 30 IQC Runs)
          </Text>
          {ljSeries.length > 0 ? (
            <LineChart
              h={240}
              data={ljSeries}
              dataKey="runLabel"
              series={[{ name: "zScore", label: "Z-Score (SD)", color: "violet.6" }]}
              referenceLines={LJ_REF_LINES}
              withDots
              withTooltip
            />
          ) : (
            <Text size="xs" c="dimmed">
              Record QC runs with target mean and SD to chart Z-score drift.
            </Text>
          )}
        </Stack>
      </Card>
    </SimpleGrid>
  );
}

/** Renders the Six Sigma assay benchmark and Pre-Analytical Rejection Pareto charts. */
function SigmaAndParetoRow({
  sigmaRows,
  paretoRows,
  isBaselinePareto,
}: {
  sigmaRows: AnalyteSigmaRow[];
  paretoRows: RejectionParetoRow[];
  isBaselinePareto: boolean;
}) {
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="sm">
      <Card padding="md">
        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={600} size="sm">
              Six Sigma Performance by Core Analyte
            </Text>
            <Badge size="xs" tone="neutral">
              CLIA/NABL Target &ge; 4σ
            </Badge>
          </Group>
          <BarChart
            h={220}
            data={sigmaRows}
            dataKey="analyte"
            series={[{ name: "sigma", label: "Sigma (σ)", color: "teal.6" }]}
            referenceLines={[
              { y: 3, color: "red.6", label: "3σ Min" },
              { y: 6, color: "green.6", label: "6σ World Class" },
            ]}
          />
        </Stack>
      </Card>
      <Card padding="md">
        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={600} size="sm">
              Pre-Analytical Specimen Rejection Pareto
            </Text>
            {isBaselinePareto && (
              <Badge size="xs" tone="neutral">
                Baseline Distribution
              </Badge>
            )}
          </Group>
          <BarChart
            h={220}
            data={paretoRows}
            dataKey="category"
            series={[{ name: "count", label: "Rejections", color: "red.6" }]}
            withTooltip
          />
        </Stack>
      </Card>
    </SimpleGrid>
  );
}

/**
 * Lab LIS Analytics Suite (`MB-265`): TAT P50/P90, Levey-Jennings Z-score trend,
 * Six Sigma assay benchmarks, and NABL Pre-Analytical Rejection Pareto chart.
 */
export function LabAnalyticsCharts({
  rejectionReasons,
}: {
  /** Optional persisted specimen rejection reasons for live Pareto breakdown. */
  rejectionReasons?: ReadonlyArray<string>;
}) {
  const tatQuery = useQuery({
    queryKey: ["lab-tat-analytics"],
    queryFn: () => labService.getLabTatAnalytics(),
  });
  const qcQuery = useQuery({
    queryKey: ["lab-qc-results"],
    queryFn: () => labService.listQcResults(),
  });
  const tatRows = Array.isArray(tatQuery.data) ? tatQuery.data : [];
  const qcResults = Array.isArray(qcQuery.data) ? qcQuery.data : [];

  const tatSummary = useMemo(() => computeTatSummary(tatRows), [tatRows]);
  const ljSeries = useMemo(() => buildLeveyJenningsZSeries(qcResults), [qcResults]);
  const sigmaRows = useMemo(() => evaluateAnalyteSixSigma(CORE_ANALYTE_SIGMA_BASELINES), []);
  const isBaselinePareto = !rejectionReasons || rejectionReasons.length === 0;
  const paretoRows = useMemo(
    () => buildRejectionPareto(isBaselinePareto ? BASELINE_REJECTION_SAMPLE : rejectionReasons),
    [isBaselinePareto, rejectionReasons],
  );

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
        <AnalyticsKpiCard
          label="TAT Median (P50)"
          value={`${tatSummary.p50Minutes} min`}
          hint="Median average turnaround across active assays"
        />
        <AnalyticsKpiCard
          label="TAT 90th Percentile (P90)"
          value={`${tatSummary.p90Minutes} min`}
          hint="Tail turnaround threshold across active assays"
        />
        <AnalyticsKpiCard
          label="Overall Within SLA"
          value={`${tatSummary.overallSlaPct.toFixed(1)}%`}
          hint={`${tatRows.length} test type(s) evaluated`}
        />
      </SimpleGrid>
      <TatAndLjRow tatSummary={tatSummary} ljSeries={ljSeries} />
      <SigmaAndParetoRow
        sigmaRows={sigmaRows}
        paretoRows={paretoRows}
        isBaselinePareto={isBaselinePareto}
      />
    </Stack>
  );
}
