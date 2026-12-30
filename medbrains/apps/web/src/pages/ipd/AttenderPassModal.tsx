import { Box, Group, SegmentedControl, Stack, Text } from "@mantine/core";
import type { AdmissionAttender, WristbandPrintData } from "@medbrains/types";
import { IconIdBadge2, IconPrinter } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { QueryError } from "@/components/QueryError";
import { Badge, Button, Modal, toast } from "@/components/ui";
import { ipdService } from "@/services/ipd.service";

export type AttenderPassTier = "primary_24x7" | "icu_restricted" | "visiting_hours";

const TIER_META: Record<
  AttenderPassTier,
  { label: string; headerText: string; bg: string; tone: "primary" | "danger" | "success" }
> = {
  primary_24x7: {
    label: "Primary 24×7",
    headerText: "PRIMARY ATTENDER PASS · 24×7 STAY",
    bg: "#0F62FE",
    tone: "primary",
  },
  icu_restricted: {
    label: "ICU Restricted",
    headerText: "ICU ATTENDER PASS · 1 AT A TIME",
    bg: "#C8102E",
    tone: "danger",
  },
  visiting_hours: {
    label: "Visiting Hours",
    headerText: "VISITOR PASS · VISITING HOURS ONLY",
    bg: "#166534",
    tone: "success",
  },
};

/** Escapes dynamic text before writing into a printable HTML attender badge. */
const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Masks an attender ID proof number keeping only the last 4 visible characters. */
export function maskIdProof(raw?: string | null): string {
  const clean = raw?.trim();
  if (!clean) return "—";
  return clean.length <= 4 ? clean : `${"X".repeat(clean.length - 4)}${clean.slice(-4)}`;
}

/** Builds a CR80 (85.6×54mm) printable hospital Attender Pass card with QR code & color-coded access band. */
export function buildAttenderPassHtml(
  attender: AdmissionAttender,
  band: WristbandPrintData,
  tier: AttenderPassTier,
): string {
  const meta = TIER_META[tier];
  const ipNo = esc(band.admission_number ?? "—");
  const uhid = esc(band.uhid);
  const ptName = esc(band.patient_name);
  const wardBed = esc(
    [band.ward_name, band.bed_number].filter(Boolean).join(" · ") || "Inpatient Ward",
  );
  const attName = esc(attender.name);
  const rel = esc(attender.relationship);
  const phone = esc(attender.phone ?? "—");
  const proof = esc(
    attender.id_proof_type
      ? `${attender.id_proof_type} · ${maskIdProof(attender.id_proof_number)}`
      : maskIdProof(attender.id_proof_number),
  );
  const qr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(band.qr_svg)}`;
  return `<!DOCTYPE html><html><head><title>Attender Pass — ${ipNo}</title><style>@page{size:86mm 54mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}.card{width:85.6mm;height:54mm;border:1px solid #333;display:flex;flex-direction:column;justify-content:space-between}.hdr{background:${meta.bg};color:#fff;padding:2.5mm 3mm;font-size:7.5pt;font-weight:700;letter-spacing:.4px;display:flex;justify-content:space-between}.body{padding:2.5mm 3mm;display:flex;justify-content:space-between;gap:2.5mm;flex:1}.col{display:flex;flex-direction:column;gap:1.2mm;min-width:0}.nm{font-size:10.5pt;font-weight:700}.row{font-size:7.5pt;line-height:1.25}.qr{width:17mm;height:17mm;flex-shrink:0}.ftr{border-top:1px dashed #666;padding:1.5mm 3mm;font-size:6.5pt;color:#444;display:flex;justify-content:space-between}</style></head><body onload="window.print();window.close();"><div class="card"><div class="hdr"><span>${meta.headerText}</span><span>${ipNo}</span></div><div class="body"><div class="col"><div class="nm">${attName}</div><div class="row"><b>Relation:</b> ${rel} · <b>Ph:</b> ${phone}</div><div class="row"><b>ID Proof:</b> ${proof}</div><div class="row"><b>Patient:</b> ${ptName} (${uhid})</div><div class="row"><b>Ward / Bed:</b> ${wardBed}</div></div><img class="qr" src="${qr}" alt="Admission QR" /></div><div class="ftr"><span>Show at security &amp; ward gate</span><span>Return at discharge</span></div></div></body></html>`;
}

/** Modal preview & CR80/thermal print desk for an inpatient Attender / Visitor Pass. */
export function AttenderPassModal({
  admissionId,
  attender,
  onClose,
}: {
  admissionId: string;
  attender: AdmissionAttender | null;
  onClose: () => void;
}) {
  const [tier, setTier] = useState<AttenderPassTier>(
    attender?.is_primary ? "primary_24x7" : "visiting_hours",
  );
  const bandQuery = useQuery({
    queryKey: ["ipd-wristband-print", admissionId],
    queryFn: () => ipdService.getWristbandPrintData(admissionId, {}),
    enabled: Boolean(attender),
  });

  if (!attender) return null;
  const meta = TIER_META[tier];

  /** Opens the formatted CR80 Attender Pass badge in a print popup window. */
  const handlePrint = () => {
    if (!bandQuery.data) return;
    const popup = window.open("", "_blank", "width=520,height=360");
    if (!popup) {
      toast.error("Allow popups to print the attender pass", { title: "Popup blocked" });
      return;
    }
    popup.document.write(buildAttenderPassHtml(attender, bandQuery.data, tier));
    popup.document.close();
  };

  return (
    <Modal opened onClose={onClose} title={`Attender Pass · ${attender.name}`} size="md">
      <Stack gap="sm">
        <SegmentedControl
          size="xs"
          value={tier}
          onChange={(v) => setTier(v as AttenderPassTier)}
          data={[
            { value: "primary_24x7", label: TIER_META.primary_24x7.label },
            { value: "icu_restricted", label: TIER_META.icu_restricted.label },
            { value: "visiting_hours", label: TIER_META.visiting_hours.label },
          ]}
        />

        {bandQuery.isError && (
          <QueryError
            error={bandQuery.error}
            onRetry={() => void bandQuery.refetch()}
            title="Could not load admission pass details"
          />
        )}

        <Box
          p="sm"
          style={{
            border: "1px solid var(--mb-border)",
            borderRadius: "var(--mantine-radius-xs)",
            background: "var(--mb-card-bg)",
          }}
        >
          <Stack gap="xs">
            <Group justify="space-between" wrap="wrap" gap="xs">
              <Badge tone={meta.tone} size="sm" leftSection={<IconIdBadge2 size={16} />}>
                {meta.headerText}
              </Badge>
              <Text size="xs" fw={700} ff="monospace">
                {bandQuery.data?.admission_number ?? "Loading IP#…"}
              </Text>
            </Group>
            <Text size="md" fw={700}>
              {attender.name}
            </Text>
            <Text size="xs" c="dimmed">
              {`${attender.relationship} · Ph: ${attender.phone ?? "—"} · ID: ${maskIdProof(attender.id_proof_number)}`}
            </Text>
            {bandQuery.data && (
              <Text size="xs">
                {`Patient: ${bandQuery.data.patient_name} (${bandQuery.data.uhid}) · ${[bandQuery.data.ward_name, bandQuery.data.bed_number].filter(Boolean).join(" · ") || "Inpatient Ward"}`}
              </Text>
            )}
          </Stack>
        </Box>

        <Group justify="flex-end" gap="xs">
          <Button tone="secondary" size="xs" onClick={onClose}>
            Close
          </Button>
          <Button
            tone="primary"
            size="xs"
            leftSection={<IconPrinter size={16} />}
            loading={bandQuery.isLoading}
            disabled={!bandQuery.data}
            onClick={handlePrint}
          >
            Print Attender Pass (CR80)
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
