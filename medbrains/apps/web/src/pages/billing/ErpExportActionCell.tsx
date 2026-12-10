import { Group, Text } from "@mantine/core";
import type { ErpExportLog } from "@medbrains/types";
import { IconDownload } from "@tabler/icons-react";
import { Badge, Button } from "@/components/ui";
import { downloadErpExportPayload, parseErpExportPayload } from "./erp-export-download";

/** Renders a download button (and balance/error state) for an ERP export row (`MB-277`). */
export function ErpExportActionCell({ row }: { row: ErpExportLog }) {
  const payload = parseErpExportPayload(row.payload);
  if (row.error_message) {
    return (
      <Text size="sm" c="danger" lineClamp={1}>
        {row.error_message}
      </Text>
    );
  }
  if (!payload) {
    return (
      <Text size="sm" c="dimmed">
        —
      </Text>
    );
  }
  return (
    <Group gap="xs" wrap="nowrap">
      {payload.balanced && (
        <Badge size="xs" tone="success">
          Balanced
        </Badge>
      )}
      <Button
        size="xs"
        tone="ghost"
        leftSection={<IconDownload size={16} />}
        onClick={() => downloadErpExportPayload(payload)}
      >
        {payload.format === "tally_xml" ? "Tally XML" : "Download CSV"}
      </Button>
    </Group>
  );
}
