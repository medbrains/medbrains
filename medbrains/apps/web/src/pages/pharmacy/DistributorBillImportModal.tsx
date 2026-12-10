import { Group, ScrollArea, Stack } from "@mantine/core";
import { IconFileUpload } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Alert, Badge, Button, Modal, Table, TextArea } from "@/components/ui";
import { type DistributorBillCsvRow, parseDistributorBillCsv } from "./marg-parity";

const SAMPLE_CSV = [
  "item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn",
  "Paracetamol 500mg Strip,PCM2409,2027-08-31,10,1,32.50,24.00,12,30049099",
  "Amoxicillin 500mg Cap,AMX112,2026-12-31,20,2,110.00,82.50,12,30041020",
].join("\n");

export interface DistributorBillImportModalProps {
  opened: boolean;
  onClose: () => void;
  /** Invoked with validated distributor bill rows when the pharmacist confirms import. */
  onImportRows?: (rows: DistributorBillCsvRow[]) => void;
}

/**
 * Marg-parity Distributor CSV Bill Import modal (`MB-261`).
 * Validates `item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn`, computes scheme-diluted
 * effective unit costs, and summarizes tax totals before confirming.
 */
export function DistributorBillImportModal({
  opened,
  onClose,
  onImportRows,
}: DistributorBillImportModalProps) {
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const parsed = useMemo(() => parseDistributorBillCsv(csvText), [csvText]);

  /** Handles confirming the validated CSV invoice rows. */
  function handleConfirm(): void {
    if (parsed.errors.length > 0 || parsed.rows.length === 0) return;
    onImportRows?.(parsed.rows);
    onClose();
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Import Distributor CSV Invoice (Marg Format)"
      size="xl"
    >
      <Stack gap="sm">
        <TextArea
          label="Distributor CSV rows"
          description="Required header: item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn"
          minRows={5}
          autosize
          value={csvText}
          onChange={(e) => setCsvText(e.currentTarget.value)}
        />

        {parsed.errors.length > 0 && (
          <Alert tone="danger" title={`${parsed.errors.length} validation error(s)`}>
            {parsed.errors.slice(0, 5).join(" · ")}
          </Alert>
        )}

        {parsed.rows.length > 0 && (
          <Stack gap="xs">
            <Group gap="xs" wrap="wrap">
              <Badge tone="primary" size="sm">
                {parsed.rows.length} line(s)
              </Badge>
              <Badge tone="neutral" size="sm">
                Taxable: {parsed.taxableTotal.toFixed(2)}
              </Badge>
              <Badge tone="neutral" size="sm">
                Tax: {parsed.taxTotal.toFixed(2)}
              </Badge>
              <Badge tone="success" size="sm">
                Grand Total: {parsed.grandTotal.toFixed(2)}
              </Badge>
            </Group>
            <ScrollArea mah={260}>
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Item</Table.Th>
                    <Table.Th>Batch</Table.Th>
                    <Table.Th>Expiry</Table.Th>
                    <Table.Th>Qty+Free</Table.Th>
                    <Table.Th>PTR / Eff. Cost</Table.Th>
                    <Table.Th>GST %</Table.Th>
                    <Table.Th>HSN</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {parsed.rows.map((row) => (
                    <Table.Tr key={`${row.batch}-${row.itemName}`}>
                      <Table.Td>{row.itemName}</Table.Td>
                      <Table.Td>{row.batch}</Table.Td>
                      <Table.Td>{row.expiry}</Table.Td>
                      <Table.Td>
                        {row.qty}+{row.freeQty}
                      </Table.Td>
                      <Table.Td>
                        {row.ptr.toFixed(2)} / <strong>{row.effectiveUnitCost.toFixed(2)}</strong>
                      </Table.Td>
                      <Table.Td>{row.gstPct}%</Table.Td>
                      <Table.Td>{row.hsn}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </Stack>
        )}

        <Group justify="flex-end" gap="xs">
          <Button tone="secondary" size="xs" onClick={onClose}>
            Cancel
          </Button>
          <Button
            tone="primary"
            size="xs"
            leftSection={<IconFileUpload size={16} />}
            disabled={parsed.errors.length > 0 || parsed.rows.length === 0}
            onClick={handleConfirm}
          >
            Stage {parsed.rows.length} invoice line(s)
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
