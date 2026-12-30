import { Card, Text } from "@mantine/core";
import { Table } from "@/components/ui";
import { money } from "./shared";

interface AgingRow {
  tpa_name?: string | null;
  claim_count: number;
  bucket_0_30: number | string;
  bucket_30_60: number | string;
  bucket_60_90: number | string;
  bucket_90_plus: number | string;
  total_outstanding: number | string;
}

/** Renders the payer-level insurance receivables aging summary table. */
export function InsuranceReceivablesAgingCard({ rows }: { rows: AgingRow[] }) {
  if (rows.length === 0) return null;
  return (
    <Card withBorder>
      <Text fw={600} mb="xs">
        Insurance Receivables Aging (per payer)
      </Text>
      <Table>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>TPA</Table.Th>
            <Table.Th ta="right">Claims</Table.Th>
            <Table.Th ta="right">0-30 days</Table.Th>
            <Table.Th ta="right">30-60</Table.Th>
            <Table.Th ta="right">60-90</Table.Th>
            <Table.Th ta="right">90+</Table.Th>
            <Table.Th ta="right">Total Outstanding</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((b) => (
            <Table.Tr key={b.tpa_name ?? "—"}>
              <Table.Td>{b.tpa_name ?? "—"}</Table.Td>
              <Table.Td ta="right">{b.claim_count}</Table.Td>
              <Table.Td ta="right">{money(b.bucket_0_30)}</Table.Td>
              <Table.Td ta="right">{money(b.bucket_30_60)}</Table.Td>
              <Table.Td ta="right">{money(b.bucket_60_90)}</Table.Td>
              <Table.Td ta="right" c="red">
                {money(b.bucket_90_plus)}
              </Table.Td>
              <Table.Td ta="right" fw={600}>
                {money(b.total_outstanding)}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Card>
  );
}
