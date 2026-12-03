/**
 * PrintSignatureBlock — the signature area of a printed document
 * (prescriptions, lab reports, certificates).
 *
 * The area never prints empty, because blank paper under "Signature" reads
 * as signed to whoever is handed it:
 *   1. no signature on a saved record → lines for the doctor's hand signature
 *      and the time, and a seal box (owner, 2026-12-03); the preview never
 *      prints unsaved content, so a blank line is never mistaken for a draft;
 *   2. signed with the signer's own image → that image;
 *   3. signed with no image → "Signed in MedBrains by <name>, Reg. no. <no>,
 *      <date>", in words. Never the name drawn in a script font: that would
 *      be handwriting the system made up. Not "Digitally signed": under the
 *      IT Act that means a CA-issued DSC, which this is not.
 *
 * Per RFCs/sprints/SPRINT-doctor-activities.md §2.4.
 */
import { Box, Group, Stack, Text } from "@mantine/core";
import type { PrintSignatureData } from "@medbrains/types";
import { QRCodeSVG } from "qrcode.react";
import { Badge, type BadgeTone, Image } from "@/components/ui";

/** What an unsigned document prints where the signature would be. */
export const NOT_SIGNED = "Not signed";

const LEGAL_CLASS: Record<string, { label: string; tone: BadgeTone }> = {
  medico_legal: { label: "Medico-legal", tone: "danger" },
  statutory_export: { label: "Statutory", tone: "warning" },
  clinical: { label: "Clinical", tone: "info" },
};

// ponytail: UTC, named. Server PDFs print the hospital's zone; the web session
// does not carry tenants.timezone yet (the locale store only defaults it), so a
// browser print stays UTC until the session loads the tenant zone.
/**
 * When a signature was made, with its zone named: "2026-06-12 09:30 UTC".
 * A payload without a readable time still prints (the generic sheet casts
 * whatever it is given); it says so instead of throwing.
 */
function signedAt(sig: PrintSignatureData): string {
  const at = new Date(sig.signed_at);
  if (Number.isNaN(at.getTime())) return "time not recorded";
  return `${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** The words a signature with no image prints: who, their registration number, when. */
export function signedInWords(sig: PrintSignatureData): string {
  const registration = sig.signer_registration ? `, Reg. no. ${sig.signer_registration}` : "";
  return `Signed in MedBrains by ${sig.signer_name ?? "the signer"}${registration}, ${signedAt(sig)}`;
}

interface PrintSignatureBlockProps {
  signatures: PrintSignatureData[] | null | undefined;
  /** Shown above the signatures (for example "Pathologist", "Surgeon"). */
  label?: string;
}

/** One labelled blank line a pen fills in; inline styles, so it survives the print popup. */
function HandLine({ label }: { label: string }) {
  return (
    <Box style={{ display: "flex", alignItems: "flex-end", gap: 8, marginTop: 14 }}>
      <Text size="sm">{label}</Text>
      <Box
        style={{ flex: 1, minWidth: 160, minHeight: 22, borderBottom: "1px solid currentColor" }}
      />
    </Box>
  );
}

/** The hand-signature block: the doctor's signature, the date and time, and a seal box. */
export function HandSignature() {
  return (
    <Box maw={360} style={{ breakInside: "avoid" }}>
      <HandLine label="Doctor's signature" />
      <HandLine label="Date & time" />
      <Box
        mt="sm"
        style={{
          width: "32mm",
          height: "32mm",
          border: "1px dashed currentColor",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text size="xs">Seal</Text>
      </Box>
    </Box>
  );
}

/** The signature area: every signer's block, or the hand-signature block when nobody signed. */
export function PrintSignatureBlock({ signatures, label }: PrintSignatureBlockProps) {
  const sigs = signatures ?? [];
  return (
    <Stack gap="xs" mt="lg">
      {label && (
        <Text size="xs" fw={600} c="var(--mb-text-secondary)">
          {label}
        </Text>
      )}
      {sigs.length === 0 && <HandSignature />}
      <Group gap="lg" align="flex-start">
        {sigs.map((sig, index) => (
          <SingleSignature key={sig.verify_ref} sig={sig} index={index} />
        ))}
      </Group>
    </Stack>
  );
}

/** One signer's block: their image or the words, then who, when, the verify ref and its QR. */
function SingleSignature({ sig, index }: { sig: PrintSignatureData; index: number }) {
  const legal = LEGAL_CLASS[sig.legal_class] ?? { label: sig.legal_class, tone: "neutral" };
  return (
    <Stack gap={2} miw={200} pt="xs" style={{ borderTop: "2px solid var(--mb-border-strong)" }}>
      {sig.display_image_url ? (
        <Image
          src={sig.display_image_url}
          alt={`Signature of ${sig.signer_name ?? "the signer"}`}
          mah={56}
          maw={200}
          fit="contain"
        />
      ) : (
        <Text size="sm">{signedInWords(sig)}</Text>
      )}
      <Text size="xs" fw={600}>
        {sig.signer_name ?? "Signer"}
      </Text>
      <Text size="xs" c="var(--mb-text-secondary)">
        {index === 0 ? "Primary" : `Co-signer ${index}`} • {signedAt(sig)}
      </Text>
      <Text size="xs" ff="monospace" c="var(--mb-text-secondary)">
        Verify: {sig.verify_ref.slice(0, 12)}…
      </Text>
      {sig.verify_url && (
        <QRCodeSVG value={sig.verify_url} size={72} title="Scan to check this signature" />
      )}
      <Group>
        <Badge size="xs" tone={legal.tone}>
          {legal.label}
        </Badge>
      </Group>
    </Stack>
  );
}
