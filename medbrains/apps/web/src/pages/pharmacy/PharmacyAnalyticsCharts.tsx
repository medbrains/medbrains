import "@mantine/charts/styles.css";
import { BarChart } from "@mantine/charts";
import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Badge, Card } from "@/components/ui";
import { pharmacyService } from "@/services/pharmacy.service";
import {
  type AbcVedChartRow,
  buildAbcVedChartRows,
  buildExpiryRiskBuckets,
  buildSlowMoverSummary,
  computeMarginSummary,
  type ExpiryRiskBucket,
  type MarginSnapshotInput,
  type SlowMoverBarRow,
} from "./pharmacy-analytics.utils";

const MARGIN_BENCHMARK_SAMPLE: ReadonlyArray<MarginSnapshotInput> = [
  { drugName: "Generic Antibiotic", mrp: 120, ptr: 82 },
  { drugName: "Scheduled Cardiac", mrp: 240, ptr: 196 },
  { drugName: "Surgical Consumable", mrp: 85, ptr: 52 },
  { drugName: "Controlled Ceiling", mrp: 60, ptr: 55 },
  { drugName: "OTC Analgesic", mrp: 40, ptr: 29 },
];

/** Renders a compact KPI metric card inside the Pharmacy Analytics Suite. */
function PharmacyKpiCard({ label, value, hint }: { label: string; value: string; hint: string }) {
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

/** Renders Expiry-at-Risk (30/60/90d) and ABC-VED matrix charts. */
function ExpiryAndAbcVedRow({
  expiryBuckets,
  abcVedRows,
}: {
  expiryBuckets: ExpiryRiskBucket[];
  abcVedRows: AbcVedChartRow[];
}) {
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="sm">
      <Card padding="md">
        <Stack gap="xs">
          <Text fw={600} size="sm">
            Expiry-at-Risk Buckets (0-30d / 31-60d / 61-90d)
          </Text>
          <BarChart
            h={230}
            data={expiryBuckets}
            dataKey="bucket"
            series={[
              { name: "batches", label: "Batches", color: "red.6" },
              { name: "unitsAtRisk", label: "Units at Risk", color: "orange.6" },
            ]}
            withLegend
          />
        </Stack>
      </Card>
      <Card padding="md">
        <Stack gap="xs">
          <Text fw={600} size="sm">
            ABC-VED Inventory Classification Matrix
          </Text>
          <BarChart
            h={230}
            data={abcVedRows}
            dataKey="abcClass"
            type="stacked"
            series={[
              { name: "vital", label: "Vital (V)", color: "red.6" },
              { name: "essential", label: "Essential (E)", color: "yellow.6" },
              { name: "desirable", label: "Desirable (D)", color: "teal.6" },
            ]}
            withLegend
          />
        </Stack>
      </Card>
    </SimpleGrid>
  );
}

/** Renders Slow-Mover locked capital and retail margin band charts. */
function SlowMoverAndMarginRow({
  topSlowMovers,
  marginBuckets,
}: {
  topSlowMovers: SlowMoverBarRow[];
  marginBuckets: Array<{ band: string; count: number }>;
}) {
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="sm">
      <Card padding="md">
        <Stack gap="xs">
          <Text fw={600} size="sm">
            Top Slow-Moving &amp; Dead Stock (Value Locked)
          </Text>
          {topSlowMovers.length > 0 ? (
            <BarChart
              h={220}
              data={topSlowMovers}
              dataKey="drugName"
              series={[{ name: "stockValue", label: "Stock Value", color: "violet.6" }]}
              withTooltip
            />
          ) : (
            <Text size="xs" c="dimmed">
              No idle batches exceeding 90 days found.
            </Text>
          )}
        </Stack>
      </Card>
      <Card padding="md">
        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={600} size="sm">
              Retail Margin Distribution (MRP vs PTR)
            </Text>
            <Badge size="xs" tone="neutral">
              Formulary Snapshot
            </Badge>
          </Group>
          <BarChart
            h={220}
            data={marginBuckets}
            dataKey="band"
            series={[{ name: "count", label: "SKU Count", color: "blue.6" }]}
            withTooltip
          />
        </Stack>
      </Card>
    </SimpleGrid>
  );
}

/**
 * Pharmacy Analytics Suite (`MB-262`): Expiry-at-Risk 30/60/90d buckets,
 * ABC-VED stacked matrix, slow-movers / dead-stock capital lockup, and margin bands.
 */
export function PharmacyAnalyticsCharts() {
  const nearExpiryQuery = useQuery({
    queryKey: ["pharmacy-near-expiry"],
    queryFn: () => pharmacyService.getNearExpiryReport({ days: "90" }),
  });
  const abcVedQuery = useQuery({
    queryKey: ["pharmacy-abc-ved"],
    queryFn: () => pharmacyService.getPharmacyAbcVed(),
  });
  const deadStockQuery = useQuery({
    queryKey: ["pharmacy-dead-stock"],
    queryFn: () => pharmacyService.getPharmacyDeadStock({ idle_days: "90" }),
  });
  const nearExpiry = Array.isArray(nearExpiryQuery.data) ? nearExpiryQuery.data : [];
  const abcVed = Array.isArray(abcVedQuery.data) ? abcVedQuery.data : [];
  const deadStock = Array.isArray(deadStockQuery.data) ? deadStockQuery.data : [];

  const expiryBuckets = useMemo(() => buildExpiryRiskBuckets(nearExpiry), [nearExpiry]);
  const abcVedRows = useMemo(() => buildAbcVedChartRows(abcVed), [abcVed]);
  const slowMovers = useMemo(() => buildSlowMoverSummary(deadStock), [deadStock]);
  const marginSummary = useMemo(() => computeMarginSummary(MARGIN_BENCHMARK_SAMPLE), []);
  const criticalBatches = expiryBuckets[0]?.batches ?? 0;

  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
        <PharmacyKpiCard
          label="Critical Expiry (<=30d)"
          value={`${criticalBatches} batch(es)`}
          hint={`${expiryBuckets[0]?.unitsAtRisk ?? 0} unit(s) expiring within 30 days`}
        />
        <PharmacyKpiCard
          label="Dead Stock Locked Value"
          value={slowMovers.totalLockedValue.toFixed(2)}
          hint={`${deadStock.length} idle SKU(s) over 90 days`}
        />
        <PharmacyKpiCard
          label="Avg Formulary Margin"
          value={`${marginSummary.avgMarginPct.toFixed(1)}%`}
          hint={`${marginSummary.lowMarginCount} SKU(s) below 10% margin`}
        />
      </SimpleGrid>
      <ExpiryAndAbcVedRow expiryBuckets={expiryBuckets} abcVedRows={abcVedRows} />
      <SlowMoverAndMarginRow
        topSlowMovers={slowMovers.topSlowMovers}
        marginBuckets={marginSummary.buckets}
      />
    </Stack>
  );
}
