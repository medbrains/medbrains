import { Box, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useHasPermission } from "@medbrains/stores";
import type { WristbandPrintData } from "@medbrains/types";
import { P } from "@medbrains/types";
import {
  IconArrowRight,
  IconBarcode,
  IconCash,
  IconCheck,
  IconIdBadge2,
} from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { WristbandPrintModal } from "@/components/Ipd/WristbandPrintModal";
import { PrintDocumentButton } from "@/components/Print/PrintDocumentButton";
import { Badge, Button, Modal, toast } from "@/components/ui";
import { ipdService } from "@/services/ipd.service";
import { PrintAdmissionButton } from "./print-admission-button";

const CARD = { border: "1px solid var(--mb-border)", borderRadius: "var(--mantine-radius-xs)" };
const CONSENTS = [
  ["consent.general", "General Admission"],
  ["consent.blood", "Blood Transfusion"],
  ["consent.dnr", "High-Risk / DNR"],
  ["consent.ama", "AMA / DAMA"],
  ["consent.teaching", "Teaching Consent"],
] as const;
const TAGS = [
  "CASE FILE",
  "BED HEAD",
  "ATTENDER PASS",
  "LAB SPECIMEN",
  "MEDICATION TRAY",
  "RADIOLOGY",
] as const;

/** Escapes dynamic text before writing into a printable HTML sticker sheet. */
const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Builds a 6-up barcode + QR adhesive label sheet for file, bed-head, pass & tubes. */
export function buildAdmissionStickerSheetHtml(d: WristbandPrintData): string {
  const [name, uhid, ipNo] = [esc(d.patient_name), esc(d.uhid), esc(d.admission_number ?? "—")];
  const meta = esc(`DOB ${d.date_of_birth ?? "—"} · ${d.gender} · BG ${d.blood_group ?? "—"}`);
  const qr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.qr_svg)}`;
  const bar = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.barcode_svg)}`;
  const cells = TAGS.map(
    (tag) =>
      `<div class="lbl"><div class="top"><div><div class="tag">${tag}</div><div class="nm">${name}</div><div class="id">UHID: ${uhid} · IP: ${ipNo}</div></div><img class="qr" src="${qr}" alt="QR" /></div><img class="bar" src="${bar}" alt="Barcode" /><div class="mt">${meta}</div></div>`,
  ).join("");
  return `<!DOCTYPE html><html><head><title>Labels — ${ipNo}</title><style>*{box-sizing:border-box}body{margin:10mm;font-family:monospace;color:#111}.g{display:grid;grid-template-columns:1fr 1fr;gap:6mm}.lbl{border:1px dashed #666;padding:3mm;display:flex;flex-direction:column;gap:2mm}.top{display:flex;justify-content:space-between;gap:2mm}.tag{font-size:7pt;font-weight:700}.nm{font-size:10pt;font-weight:700}.id{font-size:8pt}.qr{width:13mm;height:13mm}.bar{width:46mm;height:6mm}.mt{font-size:7pt}@media print{body{margin:5mm}}</style></head><body onload="window.print();window.close();"><div class="g">${cells}</div></body></html>`;
}

export interface AdmissionPacketTarget {
  admissionId: string;
  admissionNumber: string | null;
  patientId: string;
  patientName?: string | null;
  uhid?: string | null;
  wardName?: string | null;
}

/** Card 1: IPSG-1 wristband, 6-up barcode label sheet, and admission face sheet. */
function LabelsAndSlipCard(p: {
  id: string;
  canPrint: boolean;
  onBand: () => void;
  onStickers: () => void;
  busy: boolean;
}) {
  return (
    <Box p="sm" style={CARD}>
      <Stack gap="xs">
        <Text size="sm" fw={700}>
          1. Wristband, barcode labels &amp; slip
        </Text>
        <Text size="xs" c="dimmed">
          NABH IPSG 1 — attach wristband &amp; case-file/tube labels before ward transfer.
        </Text>
        <Group gap="xs" wrap="wrap">
          {p.canPrint && (
            <>
              <Button
                tone="primary"
                size="xs"
                leftSection={<IconIdBadge2 size={16} />}
                onClick={p.onBand}
              >
                Wristband (QR + Barcode)
              </Button>
              <Button
                tone="secondary"
                size="xs"
                leftSection={<IconBarcode size={16} />}
                loading={p.busy}
                onClick={p.onStickers}
              >
                6-Up File &amp; Tube Labels
              </Button>
            </>
          )}
          <PrintAdmissionButton admissionId={p.id} />
        </Group>
      </Stack>
    </Box>
  );
}

/** Card 2: Statutory admission consents and billing advance deposit handoff. */
function ConsentsAndDepositCard(p: { id: string; canBill: boolean; onDeposit: () => void }) {
  return (
    <Box p="sm" style={CARD}>
      <Stack gap="xs">
        <Text size="sm" fw={700}>
          2. Statutory consents &amp; deposit
        </Text>
        <Text size="xs" c="dimmed">
          Print admission consents for patient/attender signature right at the desk.
        </Text>
        <Group gap="xs" wrap="wrap">
          {CONSENTS.map(([key, label]) => (
            <PrintDocumentButton
              key={key}
              documentKey={key}
              recordId={p.id}
              label={label}
              size="xs"
            />
          ))}
          {p.canBill && (
            <Button
              tone="secondary"
              size="xs"
              leftSection={<IconCash size={16} />}
              onClick={p.onDeposit}
            >
              Advance Deposit
            </Button>
          )}
        </Group>
      </Stack>
    </Box>
  );
}

/** Post-Admission Operations Packet Modal: IP number, wristband, 6-up barcode labels, slip, consents & deposit. */
export function AdmissionPacketModal({
  target,
  onClose,
}: {
  target: AdmissionPacketTarget | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [bandOpen, { open: openBand, close: closeBand }] = useDisclosure(false);
  const canPrint = useHasPermission(P.IPD.WRISTBAND_PRINT);
  const canBill = useHasPermission(P.BILLING.INVOICES_LIST);
  const stickers = useMutation({
    mutationFn: (id: string) => ipdService.getWristbandPrintData(id, {}),
    onSuccess: (data) => {
      const popup = window.open("", "_blank", "width=820,height=640");
      if (!popup)
        return void toast.error("Allow popups to print barcode sticker sheet", {
          title: "Popup blocked",
        });
      popup.document.write(buildAdmissionStickerSheetHtml(data));
      popup.document.close();
    },
    onError: (err: Error) =>
      toast.error(err.message, { title: "Could not prepare barcode stickers" }),
  });

  if (!target) return null;
  const rawIp = target.admissionNumber ?? target.admissionId.slice(0, 8);
  const ipLabel = rawIp.startsWith("IP") ? rawIp : `IP ${rawIp}`;
  /** Closes the modal and navigates to the chosen workspace route. */
  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  return (
    <Modal opened onClose={onClose} title={`Admission Packet · ${ipLabel}`} size="lg">
      <Stack gap="md">
        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Group gap="xs" wrap="wrap">
            <Badge tone="success" size="sm" leftSection={<IconCheck size={16} />}>
              {ipLabel}
            </Badge>
            {target.patientName && (
              <Text size="sm" fw={700}>
                {target.patientName}
              </Text>
            )}
            {target.uhid && (
              <Text size="xs" c="dimmed" ff="monospace">
                {target.uhid}
              </Text>
            )}
            {target.wardName && (
              <Badge tone="neutral" size="xs">
                {target.wardName}
              </Badge>
            )}
          </Group>
          <Button
            tone="primary"
            size="xs"
            rightSection={<IconArrowRight size={16} />}
            onClick={() => go(`/ipd/admissions/${target.admissionId}`)}
          >
            Open Chart
          </Button>
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <LabelsAndSlipCard
            id={target.admissionId}
            canPrint={canPrint}
            onBand={openBand}
            onStickers={() => stickers.mutate(target.admissionId)}
            busy={stickers.isPending}
          />
          <ConsentsAndDepositCard
            id={target.admissionId}
            canBill={canBill}
            onDeposit={() =>
              go(`/billing?tab=invoices&patient_id=${target.patientId}&source=ipd_admission`)
            }
          />
        </SimpleGrid>
        <WristbandPrintModal
          admissionId={target.admissionId}
          opened={bandOpen}
          onClose={closeBand}
          canReprint
        />
      </Stack>
    </Modal>
  );
}
