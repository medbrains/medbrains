/**
 * 1-Click Clinical Format Converter modal — turns the current EMR draft or signed Case Sheet
 * into SOAP Case Sheet, e-Rx Slip, Lab Requisition, Referral Letter, Medical Certificate,
 * Patient WhatsApp Summary, or FHIR R4 JSON with instant Print/PDF, Copy, WhatsApp, & Download.
 */
import {
  Button,
  Code,
  CopyButton,
  Group,
  Modal,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import {
  IconBrandWhatsapp,
  IconCheck,
  IconCopy,
  IconDownload,
  IconFileExport,
  IconPrinter,
} from "@tabler/icons-react";
import { useState } from "react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import {
  CLINICAL_FORMAT_OPTIONS,
  type ClinicalFormat,
  convertCaseSheetFormat,
} from "../data/formatters";
import type { CaseSheetRecord, ClinicProfile } from "../store/clinicTypes";

export interface CaseSheetConverterModalProps {
  opened: boolean;
  onClose: () => void;
  clinic: ClinicProfile;
  sheet: CaseSheetRecord;
  patientPhone: string;
  onPrintDocument: (title: string, body: string) => void;
}

/** Triggers a clean client-side file download for any converted clinical document. */
function downloadFormattedFile(filename: string, mimeType: string, content: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Modal providing 1-click conversion and export across 7 clean clinical document formats. */
export function CaseSheetConverterModal({
  opened,
  onClose,
  clinic,
  sheet,
  patientPhone,
  onPrintDocument,
}: CaseSheetConverterModalProps) {
  const [format, setFormat] = useState<ClinicalFormat>("soap");
  const doc = convertCaseSheetFormat(format, clinic, sheet);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="xl"
      title={
        <Group gap="xs">
          <IconFileExport size={18} />
          <Text fw={700}>Convert &amp; Export Clinical Format</Text>
        </Group>
      }
    >
      <Stack gap="md">
        <ScrollArea type="auto" offsetScrollbars>
          <SegmentedControl
            value={format}
            onChange={(v) => setFormat(v as ClinicalFormat)}
            data={CLINICAL_FORMAT_OPTIONS}
          />
        </ScrollArea>

        <Text size="xs" c="dimmed">
          Instant preview of <strong>{doc.title}</strong> — edit anything in the EMR screen and
          re-export cleanly in 1 click.
        </Text>

        <ScrollArea h={340} type="always" offsetScrollbars>
          <Code block style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>
            {doc.content}
          </Code>
        </ScrollArea>

        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="xs">
            <Button
              leftSection={<IconPrinter size={16} />}
              onClick={() => onPrintDocument(doc.title, doc.content)}
            >
              Print / Save PDF
            </Button>
            <CopyButton value={doc.content}>
              {({ copied, copy }) => (
                <Button
                  variant={copied ? "light" : "default"}
                  color={copied ? "green" : undefined}
                  leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                  onClick={copy}
                >
                  {copied ? "Copied" : "Copy Text"}
                </Button>
              )}
            </CopyButton>
            <Button
              variant="default"
              leftSection={<IconDownload size={16} />}
              onClick={() => downloadFormattedFile(doc.filename, doc.mimeType, doc.content)}
            >
              Download {format === "fhir" ? "FHIR JSON" : "File"}
            </Button>
          </Group>

          <Button
            component="a"
            href={buildWhatsAppUrl(patientPhone, doc.content)}
            target="_blank"
            rel="noopener noreferrer"
            color="green"
            variant="light"
            leftSection={<IconBrandWhatsapp size={16} />}
          >
            Share on WhatsApp
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
