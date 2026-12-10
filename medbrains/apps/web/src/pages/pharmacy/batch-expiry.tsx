// IPD BatchExpiryTab — split from pharmacy.tsx (pure move).

import { Group, SegmentedControl, Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconFileUpload } from "@tabler/icons-react";
import { useState } from "react";
import { Alert, Button } from "@/components/ui";
import { BatchLedgerView } from "./batch-ledger-view";
import { DistributorBillImportModal } from "./DistributorBillImportModal";
import { DeadStockView } from "./dead-stock-view";
import type { DistributorBillCsvRow } from "./marg-parity";
import { NearExpiryView } from "./near-expiry-view";
import { SchemeCostCalculator } from "./SchemeCostCalculator";

/** Inventory batch ledger, FEFO near-expiry, dead stock, and Marg procurement tools tab. */
export function BatchExpiryTab() {
  const [view, setView] = useState("batches");
  const [importOpen, { open: openImport, close: closeImport }] = useDisclosure(false);
  const [stagedRows, setStagedRows] = useState<DistributorBillCsvRow[]>([]);

  return (
    <Stack>
      <Group justify="space-between" wrap="wrap">
        <SegmentedControl
          value={view}
          onChange={setView}
          data={[
            { label: "Batch Ledger", value: "batches" },
            { label: "Near Expiry", value: "near-expiry" },
            { label: "Dead Stock", value: "dead-stock" },
            { label: "Schemes & Rack Tools", value: "schemes" },
          ]}
        />
        <Button
          tone="secondary"
          size="xs"
          leftSection={<IconFileUpload size={14} />}
          onClick={openImport}
        >
          Import Distributor CSV
        </Button>
      </Group>

      {stagedRows.length > 0 && (
        <Alert tone="success" title={`${stagedRows.length} distributor invoice line(s) staged`}>
          Validated {stagedRows.length} batch line(s) with effective scheme unit costs ready for GRN
          entry.
        </Alert>
      )}

      {view === "batches" && <BatchLedgerView />}
      {view === "near-expiry" && <NearExpiryView />}
      {view === "dead-stock" && <DeadStockView />}
      {view === "schemes" && <SchemeCostCalculator />}

      <DistributorBillImportModal
        opened={importOpen}
        onClose={closeImport}
        onImportRows={(rows) => setStagedRows(rows)}
      />
    </Stack>
  );
}

// Surfaces the earliest-expiry batches for the drugs in this order so
// dispensers can apply FEFO at a glance. Filters the global near-expiry
// report by drug_name (NearExpiryRow doesn't carry catalog_item_id).
