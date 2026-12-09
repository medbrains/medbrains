import { Box, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useHasPermission } from "@medbrains/stores";
import { type OpdPrescriptionPrintData, P, type PrescriptionMedication } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { useRef } from "react";
import {
  PRINT_LETTERHEAD_CSS,
  PrintLetterhead,
  usePrintLetterhead,
} from "@/components/PrintLetterhead";
import { PrintSignatureBlock } from "@/components/PrintSignatureBlock";
import { SignatureSetupModal } from "@/components/Signatures/SignatureSetupModal";
import { Alert, Button, Modal } from "@/components/ui";
import { instructionsDisplayText } from "@/lib/medication-timing-utils";
import { genderLabel } from "@/lib/print/print-html";
import { printFramed } from "@/lib/print/print-layout";
import { htmlToPlainText } from "@/lib/text-shape";
import { opdService } from "@/services/opd.service";
import { buildCopyPrintHtml, copyPrintStyles, PRINT_COPY_PACKETS } from "@/utils/printCopies";

interface Props {
  opened: boolean;
  onClose: () => void;
  encounterId: string;
  /** Lines are on the pad: the preview says only saved lines print. */
  hasPadLines: boolean;
  patientName: string;
  uhid: string;
}

/** Inline CSS for the A4 — used in the modal preview AND the print window, so
 *  what's previewed is exactly what prints (print window has no module CSS). */
const RX_PRINT_CSS = `
.rxp { font-family: 'MedBrains Sans', system-ui, sans-serif; color: #161616; font-size: 12.5px; background: #fff; color-scheme: light; --mantine-color-text: #161616; --mb-text-secondary: #525252; --mb-border-strong: #161616; padding: 16px; }
.rxp-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #161616; padding-bottom: 10px; }
.rxp-hosp { font-size: 18px; font-weight: 700; }
.rxp-hosp-sub { font-size: 11px; color: #525252; margin-top: 2px; }
.rxp-doc { text-align: right; font-size: 11px; color: #525252; }
.rxp-doc b { display: block; font-size: 13px; color: #161616; }
.rxp-pt { display: flex; justify-content: space-between; gap: 16px; border: 1px solid #e0e0e0; border-radius: 4px; padding: 8px 12px; margin: 14px 0; font-size: 12px; }
.rxp-pt span { color: #525252; }
.rxp-pt b { color: #161616; }
.rxp-dx { margin: 10px 0; font-size: 12.5px; }
.rxp-dx b { color: #525252; font-weight: 600; }
.rxp-xband { background: #fff1f1; border: 1px solid #da1e28; color: #a2191f; font-weight: 600; font-size: 11px; padding: 5px 10px; border-radius: 4px; margin: 8px 0; }
.rxp-rx { font-family: 'IBM Plex Serif', Georgia, serif; font-size: 26px; font-weight: 700; margin: 6px 0; }
table.rxp-tbl { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 12px; }
table.rxp-tbl th { text-align: left; padding: 6px 8px; border-bottom: 2px solid #161616; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.06em; color: #525252; }
table.rxp-tbl td { padding: 7px 8px; border-bottom: 1px solid #e0e0e0; vertical-align: top; }
.rxp-drug b { font-weight: 600; }
.rxp-flag { display: inline-block; font-size: 8.5px; font-weight: 700; padding: 1px 5px; border-radius: 980px; background: #fff1f1; color: #a2191f; margin-left: 5px; letter-spacing: 0.03em; }
.rxp-salt { font-size: 10px; color: #8d8d8d; font-family: 'IBM Plex Mono', monospace; }
.rxp-advice { font-size: 11.5px; color: #525252; margin: 8px 0; }
.rxp-foot { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 36px; }
.rxp-fine { font-size: 9px; color: #8d8d8d; margin-top: 8px; max-width: 220px; }
${PRINT_LETTERHEAD_CSS}
${copyPrintStyles()}
`;

/** A letterhead not yet loaded prints the word "Hospital", never nothing. */
const NO_LETTERHEAD = { name: "Hospital", address: null, phone: null, logoUrl: null };

/** The patient's identifiers for every printed page, from the record when it has loaded. */
function patientOf(data: OpdPrescriptionPrintData | undefined, name: string, uhid: string) {
  const ageSex = [data?.age_display, genderLabel(data?.gender ?? "")].filter(Boolean).join(" / ");
  return { name: data?.patient_name ?? name, uhid: data?.uhid ?? uhid, ageSex };
}

/** Why the print may differ from the pad, or why there is nothing to print. */
function Notice(props: { hasPadLines: boolean; isError: boolean; isEmpty: boolean }) {
  const why = props.isError
    ? "The saved prescription could not be loaded, so there is nothing to print. Try again."
    : "No saved medicines for this visit yet. Sign & save the prescription, then print.";
  return (
    <>
      {props.hasPadLines && (
        <Alert tone="info" mb="sm">
          This prints the saved prescription. Lines still on the pad print after Sign &amp; save.
        </Alert>
      )}
      {(props.isError || props.isEmpty) && (
        <Alert tone={props.isError ? "danger" : "warning"} mb="sm">
          {why}
        </Alert>
      )}
    </>
  );
}

/** Plain text from a rich-text consultation field, or null when empty. */
function plainText(html: string | null | undefined): string | null {
  const cleaned = html ? htmlToPlainText(html).trim() : "";
  return cleaned || null;
}

/** Advice and follow-up blocks rendered as plain text (strips TipTap `<p>` tags). */
function RxPrintNotes({ data }: { data: OpdPrescriptionPrintData | undefined }) {
  const advice = plainText(data?.advice);
  const followUp = plainText(data?.follow_up_instructions);
  const followDate = data?.follow_up_date;
  return (
    <>
      {advice && <Box className="rxp-advice">Advice: {advice}</Box>}
      {(followDate || followUp) && (
        <Box className="rxp-advice">
          Follow-up: {followUp ?? ""}
          {followDate ? ` (${followDate})` : ""}
        </Box>
      )}
    </>
  );
}

/** Footer actions: Print, Close, and an optional Signature setup trigger when unsigned. */
function RxPrintFooter(props: {
  showSetupSignature: boolean;
  canPrint: boolean;
  onSetupSignature: () => void;
  onClose: () => void;
  onPrint: () => void;
}) {
  return (
    <Box mt="md" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
      <Box>
        {props.showSetupSignature && (
          <Button tone="ghost" onClick={props.onSetupSignature}>
            Set up signature
          </Button>
        )}
      </Box>
      <Box style={{ display: "flex", gap: 8 }}>
        <Button tone="ghost" onClick={props.onClose}>
          Close
        </Button>
        <Button tone="primary" onClick={props.onPrint} disabled={!props.canPrint}>
          Print
        </Button>
      </Box>
    </Box>
  );
}

/** A saved line is controlled when the catalogue marks it, or it is Schedule X or H1. */
function isControlled(med: PrescriptionMedication): boolean {
  return med.is_controlled || med.schedule === "X" || med.schedule === "H1";
}

/**
 * The A4 prescription: the hospital letterhead, the saved medicines, advice, the
 * prescriber's signature block (or "Not signed. Draft") and the pharmacist's
 * check QR. It prints what the server holds, never the unsaved pad, so a paper
 * prescription always matches the record.
 */
export function RxPrint({ opened, onClose, encounterId, hasPadLines, patientName, uhid }: Props) {
  const printRef = useRef<HTMLDivElement>(null);
  const canManageSignature = useHasPermission(P.SIGNATURES.OWN.MANAGE);
  const [sigModalOpen, sigModal] = useDisclosure(false);

  const letterhead = usePrintLetterhead();
  const { data, isError } = useQuery({
    queryKey: ["opd-prescription-print-data", encounterId],
    queryFn: () => opdService.getOpdPrescriptionPrintData(encounterId),
    enabled: opened,
  });
  const medications = data ? data.medications : [];
  const hasControlled = medications.some(isControlled);
  // The QR carries a minted token, never the encounter id (revocable, ages out).
  const { data: verifyLink } = useQuery({
    queryKey: ["prescription-verify-link", encounterId],
    queryFn: () => opdService.issuePrescriptionVerifyLink(encounterId),
    enabled: opened && medications.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const verifyUrl = verifyLink ? `${window.location.origin}/verify/rx/${verifyLink.token}` : null;

  /** Opens the print window with exactly the previewed sheet. */
  const handlePrint = () => {
    const content = printRef.current;
    if (!content) return;
    printFramed(
      {
        title: "Prescription",
        letterhead: letterhead ?? NO_LETTERHEAD,
        patient: patientOf(data, patientName, uhid),
      },
      buildCopyPrintHtml(content.innerHTML, PRINT_COPY_PACKETS.prescription),
      `<style>${RX_PRINT_CSS}</style>`,
    );
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Prescription preview" size="xl">
      <style>{RX_PRINT_CSS}</style>
      <Notice
        hasPadLines={hasPadLines}
        isError={isError}
        isEmpty={data?.medications.length === 0}
      />
      <Box ref={printRef} className="rxp">
        <Box className="rxp-head">
          <PrintLetterhead letterhead={letterhead} />
          <Box className="rxp-doc">
            <b>{data?.doctor_name ?? "—"}</b>
            {data?.doctor_qualification ?? ""}
            {data?.doctor_registration_number ? ` · Reg. ${data.doctor_registration_number}` : ""}
            {data?.department ? <Box>{data.department}</Box> : null}
          </Box>
        </Box>

        <Box className="rxp-pt">
          <Box>
            <span>Patient</span> <b>{data?.patient_name ?? patientName}</b>
            {data?.gender ? ` · ${data.gender}` : ""}
            {data?.age_display ? ` · ${data.age_display}` : ""}
          </Box>
          <Box>
            <span>UHID</span> <b>{data?.uhid ?? uhid}</b>
            {data?.encounter_date ? ` · ${data.encounter_date}` : ""}
          </Box>
        </Box>

        {data?.diagnosis && (
          <Box className="rxp-dx">
            <b>Diagnosis:</b> {data.diagnosis}
          </Box>
        )}

        {hasControlled && (
          <Box className="rxp-xband">
            Contains Schedule X / H1 / NDPS controlled drug — written Rx + register entry required.
          </Box>
        )}

        <Box className="rxp-rx">℞</Box>
        <table className="rxp-tbl">
          <thead>
            <tr>
              <th>#</th>
              <th>Medication</th>
              <th>Dose</th>
              <th>Frequency</th>
              <th>Duration</th>
              <th>Instructions</th>
            </tr>
          </thead>
          <tbody>
            {medications.map((med, i) => (
              <tr key={`${i}-${med.drug_name}`}>
                <td>{String(i + 1).padStart(2, "0")}</td>
                <td className="rxp-drug">
                  <b>{med.drug_name}</b>
                  {(med.schedule === "X" || med.schedule === "H1") && (
                    <span className="rxp-flag">{med.schedule}</span>
                  )}
                  {med.is_controlled && <span className="rxp-flag">NDPS</span>}
                  {med.generic_name && <Box className="rxp-salt">{med.generic_name}</Box>}
                </td>
                <td>{[med.dose, med.route].filter(Boolean).join(" · ")}</td>
                <td>{med.frequency}</td>
                <td>{med.duration}</td>
                <td>{instructionsDisplayText(med.instructions) ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <RxPrintNotes data={data} />

        <Box className="rxp-foot">
          <Box>
            {verifyUrl && <QRCodeSVG value={verifyUrl} size={72} />}
            <Text className="rxp-fine">
              {verifyUrl
                ? "Pharmacist: scan to check these medicines against the hospital's record."
                : "Verification code unavailable"}
            </Text>
          </Box>
          <PrintSignatureBlock signatures={data?.signatures} label="Prescriber" />
        </Box>
      </Box>

      <RxPrintFooter
        showSetupSignature={canManageSignature && data?.signatures.length === 0}
        canPrint={medications.length > 0}
        onSetupSignature={sigModal.open}
        onClose={onClose}
        onPrint={handlePrint}
      />
      <SignatureSetupModal opened={sigModalOpen} onClose={sigModal.close} />
    </Modal>
  );
}
