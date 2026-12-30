import { Box, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import type { AgenticObservabilitySummary, AgenticRunOutcome } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { Alert, Badge, Button, Panel } from "@/components/ui";
import { opdService } from "@/services/opd.service";

const TILE = {
  border: "1px solid var(--mb-border)",
  borderRadius: "var(--mantine-radius-xs)",
  background: "var(--mb-card-bg)",
} as const;

/** Maps an agentic run outcome enum to its semantic Carbon badge tone. */
export function outcomeBadgeTone(
  o: AgenticRunOutcome,
): "success" | "primary" | "warning" | "danger" | "neutral" {
  if (o === "AutoApplied" || o === "HitlApproved") return "success";
  if (o === "HitlDrafted") return "primary";
  if (o === "StatutoryBlocked" || o === "Failed") return "danger";
  return "warning";
}

/** One compact metric tile in the Agentic Observability header grid. */
function MetricTile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Box p="xs" style={TILE}>
      <Text size="xs" c="dimmed" fw={600}>
        {label}
      </Text>
      <Text size="md" fw={700} ff="monospace">
        {value}
      </Text>
      <Text size="xs" c="dimmed" lineClamp={1}>
        {hint}
      </Text>
    </Box>
  );
}

/** Renders bounded hash-chained agentic run metrics and recent audit traces inside the OPD switchboard. */
export function AgenticObservabilityPanel({ enabled }: { enabled: boolean }) {
  const query = useQuery<AgenticObservabilitySummary>({
    queryKey: ["opd-agentic-observability"],
    queryFn: () => opdService.getAgenticObservability(),
    enabled,
  });

  if (query.isError) {
    return (
      <Alert tone="danger" title="Could not load AI activity log">
        <Group justify="space-between" align="center" gap="xs">
          <Text size="xs">
            Telemetry could not be read from the audit log. Retry to inspect runs.
          </Text>
          <Button size="xs" tone="secondary" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </Group>
      </Alert>
    );
  }
  if (query.isLoading || !query.data)
    return (
      <Text size="xs" c="dimmed">
        Loading hash-chained AI activity…
      </Text>
    );

  const s = query.data;
  const hitl = s.hitl_drafted + s.hitl_approved + s.hitl_rejected;

  return (
    <Stack gap="sm">
      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
        <MetricTile
          label="Total runs"
          value={`${s.total_runs}`}
          hint={`${s.by_module.length} active module(s)`}
        />
        <MetricTile
          label="Auto vs HITL"
          value={`${s.auto_applied} / ${hitl}`}
          hint={`${s.hitl_approved} approved · ${s.hitl_rejected} rejected`}
        />
        <MetricTile
          label="Hard-locked"
          value={`${s.statutory_blocked}`}
          hint={`${s.failed} failed`}
        />
        <MetricTile
          label="P95 latency"
          value={`${s.p95_latency_ms} ms`}
          hint={`${s.total_tokens} tokens`}
        />
      </SimpleGrid>
      <Panel
        title="Recent hash-chained traces"
        actions={<Badge tone="neutral">{`${s.recent_traces.length} shown`}</Badge>}
      >
        {s.recent_traces.length === 0 ? (
          <Text size="xs" c="dimmed">
            No agentic evaluations recorded yet for this hospital.
          </Text>
        ) : (
          <Stack gap="xs">
            {s.recent_traces.slice(0, 8).map((tr) => (
              <Group key={tr.id} justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                <Stack gap={2}>
                  <Group gap="xs" wrap="wrap">
                    <Text size="xs" fw={600} ff="monospace">
                      {tr.record.action}
                    </Text>
                    <Badge size="xs" tone={outcomeBadgeTone(tr.record.outcome)}>
                      {tr.record.outcome}
                    </Badge>
                    {tr.record.statutory_lock && (
                      <Badge size="xs" tone="danger">
                        {tr.record.statutory_lock}
                      </Badge>
                    )}
                  </Group>
                  <Text size="xs" c="dimmed" lineClamp={1}>
                    {tr.record.rationale}
                  </Text>
                </Stack>
                <Text size="xs" c="dimmed" ff="monospace">{`${tr.record.latency_ms}ms`}</Text>
              </Group>
            ))}
          </Stack>
        )}
      </Panel>
    </Stack>
  );
}
