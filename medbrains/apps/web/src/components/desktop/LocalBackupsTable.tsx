import { Stack, Text } from "@mantine/core";
import { Badge, Divider, Table } from "@/components/ui";
import {
  backupKindLabel,
  formatBackupSize,
  formatEpochTime,
  type LocalBackupEntry,
} from "./desktop-sync-status";

/** Renders the local backup logs section inside the desktop sync modal. */
export function LocalBackupsTable({ backups }: { backups: LocalBackupEntry[] }) {
  return (
    <>
      <Divider />
      <Stack gap="xs">
        <Text size="sm" fw={600}>
          Local Backup Logs ({backups.length})
        </Text>
        {backups.length === 0 ? (
          <Text size="sm" c="dimmed">
            No local safety backup files on this PC yet.
          </Text>
        ) : (
          <Table.ScrollContainer minWidth={420}>
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Time</Table.Th>
                  <Table.Th>Type</Table.Th>
                  <Table.Th>File</Table.Th>
                  <Table.Th>Size</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {backups.map((b) => {
                  const meta = backupKindLabel(b.kind);
                  return (
                    <Table.Tr key={b.filename}>
                      <Table.Td>{formatEpochTime(b.modified_at_secs)}</Table.Td>
                      <Table.Td>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" ff="var(--mb-font-mono)">
                          {b.filename}
                        </Text>
                      </Table.Td>
                      <Table.Td>{formatBackupSize(b.size_bytes)}</Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
        <Text size="xs" c="dimmed">
          Cloud logs: Admin &rarr; System Health &rarr; Database backups.
        </Text>
      </Stack>
    </>
  );
}
