/** Live official cloud & bare-metal infrastructure comparison panel (CP-2a.4b). */
import { Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import type {
  InfraProviderEstimate,
  InfraSizingInput,
  RegionZone,
} from "@medbrains/api/modules/control-plane";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconExternalLink, IconServer } from "@tabler/icons-react";
import { useState } from "react";
import { Alert, Badge, Button, Card, Select, Table } from "@/components/ui";
import { useEstimateInfraMutation } from "./control-plane.queries";
import { DeployKitDownloadBar, DeployModeToggle } from "./deploy-kit-bar";
import type { DeploymentMode } from "./deployment-topology";
import {
  formatInfraTotal,
  INFRA_CURRENCY_OPTIONS,
  INFRA_PROVIDER_IDS,
  INFRA_PROVIDER_LABELS,
  INFRA_REGION_OPTIONS,
  INFRA_SOURCE_META,
  isRegionZone,
  safeCalculatorUrl,
} from "./infra-compare-meta";
import { currencyMinorExponent, formatMinor } from "./pricing-catalog";

/** Renders one provider row with live/cached total, provenance badge, and official calculator link. */
function EstimateRow({ est }: { est: InfraProviderEstimate }) {
  const [srcLabel, srcTone] = INFRA_SOURCE_META[est.source];
  const url = safeCalculatorUrl(est.calculator_url);
  return (
    <Table.Tr>
      <Table.Td fw={600}>{INFRA_PROVIDER_LABELS[est.provider]}</Table.Td>
      <Table.Td>{est.region}</Table.Td>
      <Table.Td fw={600}>{formatInfraTotal(est)}</Table.Td>
      <Table.Td>
        <Badge tone={srcTone}>{srcLabel}</Badge>
      </Table.Td>
      <Table.Td>
        <Stack gap={4}>
          {est.items.map((i) => (
            <Text key={`${i.category}-${i.provider_sku}`} size="xs">
              {i.quantity}x {i.description} (
              {formatMinor(i.monthly_minor, est.minor_unit_exponent, est.currency_code)})
            </Text>
          ))}
          {est.notes[0] && (
            <Text size="xs" c="dimmed">
              {est.notes[0]}
            </Text>
          )}
          {url && (
            <Group>
              <Button
                component="a"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                tone="ghost"
                size="xs"
                rightSection={<IconExternalLink size={16} />}
              >
                Official calculator
              </Button>
            </Group>
          )}
        </Stack>
      </Table.Td>
    </Table.Tr>
  );
}

/** Side-by-side live cloud & bare-metal infrastructure estimator backed by official vendor APIs. */
export function InfraComparePanel({
  defaultScale,
  getFacilityName,
  getScale,
}: {
  defaultScale: InfraSizingInput;
  getFacilityName?: () => string;
  getScale?: () => InfraSizingInput;
}) {
  const canQuote = useHasPermission(P.CONTROL_PLANE.PRICING_QUOTE);
  const estimate = useEstimateInfraMutation();
  const [zone, setZone] = useState<RegionZone>("south_asia");
  const [currency, setCurrency] = useState("USD");
  const [mode, setMode] = useState<DeploymentMode>(() =>
    defaultScale.high_availability ? "scalable_cluster" : "standalone",
  );
  /** Builds sizing with high_availability driven by the chosen deployment mode. */
  const sizingFor = (m: DeploymentMode): InfraSizingInput => ({
    ...(getScale ? getScale() : defaultScale),
    high_availability: m === "scalable_cluster",
  });
  /** Runs the live cloud & bare-metal vendor pricing lookup for the chosen topology. */
  const runCompare = (m: DeploymentMode = mode) =>
    estimate.mutate({
      sizing: sizingFor(m),
      zone,
      providers: INFRA_PROVIDER_IDS,
      currency_code: currency,
      minor_unit_exponent: currencyMinorExponent(currency),
    });

  const res = estimate.data;
  const s = res?.sizing;
  const shownScale: InfraSizingInput = {
    ...(estimate.variables?.sizing ?? defaultScale),
    high_availability: mode === "scalable_cluster",
  };

  return (
    <Stack gap="md" data-testid="control-plane-infra-panel">
      <Card padding="md" withBorder>
        <Stack gap="sm">
          <Group justify="space-between" wrap="wrap">
            <Group gap="xs">
              <IconServer size={20} />
              <Title order={4}>Live cloud & bare-metal provider comparison</Title>
            </Group>
            <Badge tone="neutral" data-testid="infra-scale-badge">
              {shownScale.campuses} campus(es) · {shownScale.total_beds} beds ·{" "}
              {shownScale.clinical_seats} seats{shownScale.high_availability ? " · HA" : ""}
              {shownScale.has_radiology_pacs ? " · PACS" : ""}
            </Badge>
          </Group>
          <Text size="xs" c="dimmed">
            Queries official Azure Retail Prices & Vultr Bare Metal APIs live, with direct links to
            AWS, GCP, OVHcloud, and Sovereign Air-Gap calculators.
          </Text>
          <DeployModeToggle
            mode={mode}
            onChange={(next) => {
              setMode(next);
              if (estimate.data && canQuote) runCompare(next);
            }}
          />
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
            <Select
              label="Deployment region"
              data={INFRA_REGION_OPTIONS}
              value={zone}
              onChange={(v) => v && isRegionZone(v) && setZone(v)}
            />
            <Select
              label="Display currency"
              data={INFRA_CURRENCY_OPTIONS}
              value={currency}
              onChange={(v) => v && setCurrency(v)}
            />
          </SimpleGrid>
          {estimate.isError && (
            <Alert tone="danger" title="Infrastructure comparison failed">
              {estimate.error instanceof Error ? estimate.error.message : "Retry lookup."}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button
              tone="primary"
              loading={estimate.isPending}
              disabled={!canQuote}
              onClick={() => runCompare()}
            >
              Compare live official prices
            </Button>
          </Group>
          <DeployKitDownloadBar
            key={mode}
            mode={mode}
            getFacilityName={() => getFacilityName?.() || "MedBrains Hospital"}
            getScale={() => sizingFor(mode)}
          />
        </Stack>
      </Card>
      {res && s && (
        <Card padding="md" withBorder data-testid="infra-compare-results">
          <Stack gap="sm">
            <Group gap="xs" wrap="wrap" data-testid="infra-sizing-badges">
              <Badge tone="info">
                App: {s.app_nodes}x {s.app_vcpu} vCPU / {s.app_ram_gb} GB ({s.azure_vm_sku})
              </Badge>
              <Badge tone="info">
                DB: {s.db_vcpu} vCPU / {s.db_ram_gb} GB{s.db_ha_standby ? " HA" : ""}
              </Badge>
              <Badge tone="neutral">
                Storage: {s.block_storage_gb} GB SSD · {s.object_storage_gb} GB Obj
              </Badge>
            </Group>
            <Table>
              <Table.Thead>
                <Table.Tr>
                  {["Provider", "Region", "Est. monthly", "Source", "Details & calculator"].map(
                    (h) => (
                      <Table.Th key={h}>{h}</Table.Th>
                    ),
                  )}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {res.estimates.map((est) => (
                  <EstimateRow key={`${est.provider}-${est.region}`} est={est} />
                ))}
              </Table.Tbody>
            </Table>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
