import { Box, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { Alert, Badge, Panel, Table } from "@/components/ui";
import { formatDateTime } from "@/lib/date-utils";
import { integrationService } from "@/services/integration.service";

/**
 * Displays metadata for dead-lettered outbox events (`outbox_dlq`) so clinical
 * and operations teams can see failed events without exposing raw payloads.
 */
export function DeadLettersCard() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["integration-dead-letters"],
    queryFn: () => integrationService.listDeadLetters(),
  });

  const badgeTone = isError || (data && data.length > 0) ? "danger" : "success";
  const badgeLabel = isError
    ? "Unavailable"
    : data === undefined
      ? "Loading"
      : `${data.length} dead-lettered`;

  return (
    <Panel
      title="Dead-letter events"
      description="Events that exhausted retries and moved to the dead-letter queue (metadata only; patient payloads are never shown here)."
    >
      <Badge tone={badgeTone} mb="sm">
        {badgeLabel}
      </Badge>
      {isError ? (
        <Alert tone="danger" title="Dead-letter events could not be loaded">
          Whether any clinical or integration events failed is unknown right now. Refresh to try
          again.
        </Alert>
      ) : (
        <Box style={{ overflowX: "auto" }} tabIndex={0} aria-label="Dead-letter events table">
          <Table verticalSpacing="sm" highlightOnHover style={{ minWidth: 520 }}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Event</Table.Th>
                <Table.Th style={{ width: 96 }}>Attempts</Table.Th>
                <Table.Th>Last error</Table.Th>
                <Table.Th style={{ width: 190 }}>Moved at</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {(isLoading || data === undefined) && (
                <Table.Tr>
                  <Table.Td colSpan={4}>
                    <Text c="dimmed" size="sm" ta="center" py="md">
                      Loading…
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
              {data !== undefined && data.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={4}>
                    <Text c="dimmed" size="sm" ta="center" py="md">
                      No dead-lettered events.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
              {data?.map((row) => (
                <Table.Tr key={row.id}>
                  <Table.Td>
                    <Text ff="monospace" size="xs">
                      {row.event_type}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{row.attempts}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" c="dimmed">
                      {row.last_error ?? "—"}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" c="dimmed">
                      {formatDateTime(row.moved_at)}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Box>
      )}
    </Panel>
  );
}
