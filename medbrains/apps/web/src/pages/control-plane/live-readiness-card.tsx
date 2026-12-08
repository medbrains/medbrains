/** Live 1-click hospital readiness diagnostics card for Control Plane Go-live SOPs (CP-3). */
import { Group, Stack, Text, Title } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconHeartbeat, IconPlayerPlay } from "@tabler/icons-react";
import { Badge, type BadgeTone, Button, Card, Table } from "@/components/ui";
import {
  type LiveReadinessReport,
  type ReadinessLevel,
  useRunLiveReadinessMutation,
} from "./live-readiness.service";

/** Maps a readiness check level to a semantic badge tone and label. */
function levelMeta(level: ReadinessLevel): { tone: BadgeTone; label: string } {
  if (level === "ok") return { tone: "success", label: "Pass" };
  if (level === "warn") return { tone: "warning", label: "Warning" };
  return { tone: "danger", label: "Fail" };
}

/** Summarizes overall pass/warn/fail counts across a live readiness report. */
function summaryBadge(report: LiveReadinessReport): { tone: BadgeTone; label: string } {
  const fails = report.checks.filter((c) => c.level === "fail").length;
  if (fails > 0) return { tone: "danger", label: `${fails} failing` };
  const warns = report.checks.filter((c) => c.level === "warn").length;
  if (warns > 0) return { tone: "warning", label: `${warns} warning(s)` };
  return { tone: "success", label: "All checks passing" };
}

/** Runs live backend preflight, DB migration, setup master, and DNS checks in one click. */
export function LiveReadinessCard() {
  const canCheck = useHasPermission(P.ADMIN.SETTINGS.GENERAL.MANAGE);
  const probe = useRunLiveReadinessMutation();
  const report = probe.data;
  const summary = report ? summaryBadge(report) : null;

  return (
    <Card padding="md" withBorder data-testid="control-plane-live-readiness">
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Group gap="xs">
            <IconHeartbeat size={20} />
            <Stack gap={2}>
              <Title order={4}>Live hospital readiness checks</Title>
              <Text size="xs" c="dimmed">
                Verifies live server preflight, secrets backend, database migrations, setup masters,
                and DNS status.
              </Text>
            </Stack>
          </Group>
          <Group gap="xs">
            {summary && <Badge tone={summary.tone}>{summary.label}</Badge>}
            <Button
              tone="primary"
              size="xs"
              leftSection={<IconPlayerPlay size={16} />}
              loading={probe.isPending}
              disabled={!canCheck}
              onClick={() => probe.mutate()}
            >
              Run live readiness check
            </Button>
          </Group>
        </Group>

        {!canCheck && (
          <Text size="xs" c="dimmed">
            Requires admin settings permission (`admin.settings.general.manage`) to run live server
            checks.
          </Text>
        )}

        {report && (
          <Stack gap="xs">
            <Group gap="xs" wrap="wrap">
              {report.deployMode && <Badge tone="info">Deploy: {report.deployMode}</Badge>}
              {report.secretsBackend && (
                <Badge tone="neutral">Secrets: {report.secretsBackend}</Badge>
              )}
              {report.serverVersion && <Badge tone="neutral">Server: {report.serverVersion}</Badge>}
            </Group>
            <Table striped highlightOnHover withTableBorder>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Check</Table.Th>
                  <Table.Th>Status</Table.Th>
                  <Table.Th>Live detail</Table.Th>
                  <Table.Th>Action</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {report.checks.map((row) => {
                  const meta = levelMeta(row.level);
                  return (
                    <Table.Tr key={row.id}>
                      <Table.Td fw={500}>{row.label}</Table.Td>
                      <Table.Td>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </Table.Td>
                      <Table.Td>{row.detail}</Table.Td>
                      <Table.Td>
                        <Text size="xs" c="dimmed">
                          {row.fix ?? "None"}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
