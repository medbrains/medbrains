import { Button, Menu } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { apiApi } from "@medbrains/api/modules/api";
import { documentsApi } from "@medbrains/api/modules/documents";
import { IconDownload, IconFileTypePdf, IconPrinter } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { printHtmlDocument } from "@/lib/print/print-transport";

interface DocumentActionsProps {
  /** Built-in template code, e.g. "invoice_gst", "lab_report". */
  templateCode: string;
  /** Source entity id the template binds to (invoice/order/admission…). */
  sourceId: string;
  size?: "xs" | "sm";
  disabled?: boolean;
  /** Button text when a screen offers more than one document. */
  label?: string;
}

/**
 * Server-rendered PDF actions (epic #267): generate via Gotenberg,
 * open/download through the authenticated documents API, or hand to
 * the print queue. Browser window.print paths remain as fallback.
 */
export function DocumentActions({
  templateCode,
  sourceId,
  size = "xs",
  disabled,
  label = "PDF",
}: DocumentActionsProps) {
  const renderMutation = useMutation({
    mutationFn: () =>
      documentsApi.renderDocument({
        template_code: templateCode,
        source_id: sourceId,
        allow_html_fallback: true,
      }),
    // A document that could not be made must say so, not do nothing.
    onError: (error: Error) =>
      notifications.show({
        title: "Document not generated",
        message: error.message,
        color: "danger",
      }),
  });

  const generateAndOpen = async () => {
    const result = await renderMutation.mutateAsync();
    if (result.html) {
      printHtmlDocument(result.html);
      return result;
    }
    if (result.document_output_id) {
      window.open(apiApi.downloadDocumentUrl(result.document_output_id), "_blank");
    }
    return result;
  };

  const queuePrint = async () => {
    const result = await renderMutation.mutateAsync();
    if (result.html || !result.document_output_id) {
      if (result.html) printHtmlDocument(result.html);
      return;
    }
    try {
      const job = await documentsApi.queueDocumentPrint(result.document_output_id, { copies: 1 });
      notifications.show({
        title: "Sent to the printer",
        message: `Queued on ${job.printer_name}.`,
        color: "success",
      });
    } catch (error) {
      // No printer for this document must say so, not do nothing.
      notifications.show({
        title: "Not sent to a printer",
        message: (error as Error).message,
        color: "danger",
      });
    }
  };

  return (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <Button
          size={size}
          variant="light"
          leftSection={<IconFileTypePdf size={14} />}
          loading={renderMutation.isPending}
          disabled={disabled}
        >
          {label}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={<IconDownload size={14} />}
          onClick={() => {
            void generateAndOpen().catch(() => undefined);
          }}
        >
          Generate & open PDF
        </Menu.Item>
        <Menu.Item
          leftSection={<IconPrinter size={14} />}
          onClick={() => {
            void queuePrint().catch(() => undefined);
          }}
        >
          Send to print queue
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
