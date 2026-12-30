/**
 * Print-only clinical document renderer (Case Sheet, Pharmacy Slip, Discharge Summary,
 * Billing Receipt, and Day-Close Cash/UPI Collection Report).
 */
import { Box, Image, Stack, Text, Title } from "@mantine/core";
import { QRCodeSVG } from "qrcode.react";
import { COUNTRY_PACKS } from "../data/packs";
import type {
  BedSlot,
  BillEntry,
  CaseSheetRecord,
  ClinicProfile,
  PharmacyOrder,
} from "../store/clinicTypes";

export type PrintPayload =
  | { kind: "casesheet"; data: CaseSheetRecord }
  | { kind: "rx"; data: PharmacyOrder }
  | { kind: "discharge"; data: BedSlot }
  | { kind: "receipt"; data: BillEntry }
  | { kind: "dayclose"; bills: BillEntry[] }
  | { kind: "document"; title: string; body: string }
  | { kind: "qr_standee"; publicUrl: string; bookingUrl: string; variant?: "counter" | "door" }
  | null;

export interface PrintableSheetProps {
  clinic: ClinicProfile;
  payload: PrintPayload;
}

/** Renders the active clinical document strictly in `@media print` output. */
export function PrintableSheet({ clinic, payload }: PrintableSheetProps) {
  if (!payload) return null;
  const pack = COUNTRY_PACKS[clinic.country];
  const sym = pack.symbol;

  return (
    <Box className="print-sheet">
      <Stack gap="xs">
        <Title order={3}>{clinic.name}</Title>
        <Text size="sm">
          {clinic.doctor}
          {clinic.qualification ? ` · ${clinic.qualification}` : ""}
          {clinic.regNumber ? ` (Reg: ${clinic.regNumber})` : ""} · {pack.name} ({pack.regulator})
        </Text>
        {(clinic.address || clinic.phone) && (
          <Text size="xs">
            {[clinic.address, clinic.city, clinic.phone].filter(Boolean).join(" · ")}
          </Text>
        )}

        {payload.kind === "casesheet" && (
          <Box className="print-box">
            <Title order={4}>CLINICAL CASE SHEET &amp; e-PRESCRIPTION</Title>
            <Text size="sm">
              Patient: {payload.data.patient} · Date: {payload.data.date}
            </Text>
            <Text size="sm" fw={700} c="red" mt="xs">
              ALLERGIES: {payload.data.allergies.join(", ") || "NKDA (No Known Drug Allergy)"}
            </Text>
            <Text size="sm" mt="xs">
              Vitals: {payload.data.vitals}
            </Text>
            {payload.data.specialtyNote && (
              <Text size="sm">Specialty Assessment: {payload.data.specialtyNote}</Text>
            )}
            <Text size="sm">Assessment: {payload.data.assessment}</Text>
            <Text size="sm">Plan: {payload.data.plan}</Text>
            <Text size="sm" mt="xs">
              Prescriptions: {payload.data.meds.join("; ") || "None"}
            </Text>
            <Text size="sm">Lab Orders: {payload.data.labs.join("; ") || "None"}</Text>
          </Box>
        )}

        {payload.kind === "rx" && (
          <Box className="print-box">
            <Title order={4}>PHARMACY DISPENSING SLIP ({payload.data.id})</Title>
            <Text size="sm">Patient: {payload.data.patient}</Text>
            <Text size="sm" fw={700} c="red">
              ALLERGIES: {payload.data.allergies.join(", ") || "NKDA"}
            </Text>
            <Text size="sm" mt="xs">
              Medicines: {payload.data.meds.join("; ")}
            </Text>
            <Text size="sm" fw={700} mt="xs">
              Estimated Total: {sym}
              {payload.data.total}
            </Text>
          </Box>
        )}

        {payload.kind === "discharge" && (
          <Box className="print-box">
            <Title order={4}>DAY-CARE / IPD DISCHARGE SUMMARY ({payload.data.id})</Title>
            <Text size="sm">
              Patient: {payload.data.patient} · Admitted: {payload.data.admittedAt}
            </Text>
            <Text size="sm">Diagnosis: {payload.data.diagnosis}</Text>
            <Text size="sm" fw={700} c="red">
              ALLERGIES: {payload.data.allergies.join(", ") || "NKDA"}
            </Text>
            <Text size="sm" mt="xs">
              Ward Notes: {payload.data.notes.join(" | ")}
            </Text>
          </Box>
        )}

        {payload.kind === "receipt" && (
          <Box className="print-box">
            <Title order={4}>CLINIC RECEIPT / INVOICE ({payload.data.id})</Title>
            <Text size="sm">
              Patient: {payload.data.patient} · Date: {payload.data.date}
            </Text>
            <Text size="sm">Items: {payload.data.items}</Text>
            <Text size="sm">Payment Mode: {payload.data.mode}</Text>
            <Text size="sm" fw={700} mt="xs">
              Amount: {sym}
              {payload.data.amount} ({pack.taxLabel} {clinic.taxRate}%)
            </Text>
          </Box>
        )}

        {payload.kind === "dayclose" && (
          <Box className="print-box">
            <Title order={4}>DAILY CASH &amp; UPI COLLECTION DAY-CLOSE REPORT</Title>
            {payload.bills.map((b) => (
              <Text key={b.id} size="sm">
                {b.id} · {b.patient} · {b.items} · {b.mode} · {sym}
                {b.amount}
              </Text>
            ))}
          </Box>
        )}

        {payload.kind === "document" && (
          <Box className="print-box">
            <Title order={4}>{payload.title.toUpperCase()}</Title>
            <Text size="sm" mt="xs" style={{ whiteSpace: "pre-wrap", fontFamily: "monospace" }}>
              {payload.body}
            </Text>
          </Box>
        )}

        {payload.kind === "qr_standee" && (
          <Box className="print-box" style={{ textAlign: "center", padding: 28 }}>
            <Title order={2}>{clinic.name}</Title>
            <Text size="md" fw={700} mt={4}>
              {clinic.doctor} {clinic.qualification ? `· ${clinic.qualification}` : ""}
              {clinic.regNumber ? ` (Reg: ${clinic.regNumber})` : ""}
            </Text>
            <Text size="sm" mt={6} mb="lg">
              {payload.variant === "door"
                ? "Clinic Closed? Scan to Book Tomorrow's First Token or an Online Video Consult"
                : "Scan to View Doctor Profile, OPD Timings & Book Instant Video / Clinic Visit"}
            </Text>
            <Box style={{ display: "inline-block", padding: 16, border: "2px solid #000" }}>
              <QRCodeSVG value={payload.publicUrl} size={220} />
            </Box>
            <Text size="sm" fw={700} mt="md">
              OPD Timings: {clinic.opdMorning} · {clinic.opdEvening}
            </Text>
            <Text size="xs" mt={4}>
              {[clinic.locality, clinic.city, clinic.postalCode].filter(Boolean).join(", ")}
            </Text>
            <Text size="xs" mt={2}>
              {payload.publicUrl}
            </Text>
          </Box>
        )}

        {clinic.signatureDataUrl && payload.kind !== "qr_standee" && (
          <Box mt="md">
            <Image
              src={clinic.signatureDataUrl}
              alt="Doctor digital signature"
              h={48}
              w="auto"
              fit="contain"
            />
            <Text size="xs" fw={600}>
              {clinic.doctor} {clinic.regNumber ? `· Reg. ${clinic.regNumber}` : ""}
            </Text>
          </Box>
        )}

        <Text size="xs" mt="md">
          Generated by DocTalk (app.docta.lk) — Powered by MedBrains Hospital OS.
        </Text>
      </Stack>
    </Box>
  );
}
