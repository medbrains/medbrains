/**
 * The printed prescription from the encounter's print menu
 * (`printDocument("opd-prescription" | "prescription", encounterId)`): the
 * framed A4 page with letterhead, the patient on every page, the saved
 * medicines, advice as text and the signature block. Before this, both keys
 * printed the generic field dump: raw `<p>` tags, the timing JSON, and the
 * signature image as base64 text.
 */
import type {
  OpdPrescriptionPrintData,
  PrescriptionPrintData,
  PrintSignatureData,
} from "@medbrains/types";
import { instructionsDisplayText } from "@/lib/medication-timing-utils";
import { htmlToPlainText } from "@/lib/text-shape";
import { esc, genderLabel, type PrintPage } from "./print-html";
import { framedPage, type PrintLetterheadData } from "./print-layout";
import { signatureSection } from "./signature-html";

/** One medicine line as the sheet prints it. */
interface RxLine {
  drug: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string | null;
  flag: string | null;
}

/** Everything the sheet prints, whichever endpoint it came from. */
interface RxSheet {
  title: string;
  letterhead: PrintLetterheadData;
  patient: { name: string; uhid: string; ageSex: string };
  facts: Array<[string, string | null]>;
  lines: RxLine[];
  advice: string | null;
  followUp: string | null;
  signatures: PrintSignatureData[];
}

/** Rich text from the consultation editor as plain words; null when empty. */
function plain(html: string | null | undefined): string | null {
  const text = html ? htmlToPlainText(html).trim() : "";
  return text || null;
}

/** The medicines table; the dose column right-aligned, each row kept on one page. */
function linesHtml(lines: RxLine[]): string {
  if (lines.length === 0) return "<p>No medicines saved on this visit.</p>";
  const rows = lines
    .map(
      (l, i) =>
        `<tr><td class="num">${i + 1}</td><td><b>${esc(l.drug)}</b>${l.flag ? ` <span class="band">${esc(l.flag)}</span>` : ""}</td>` +
        `<td class="num">${esc(l.dose)}</td><td>${esc(l.frequency)}</td><td>${esc(l.duration)}</td>` +
        `<td>${esc(l.instructions ?? "")}</td></tr>`,
    )
    .join("");
  return (
    `<table class="rows"><thead><tr><th>#</th><th>Medicine</th><th class="num">Dose</th>` +
    `<th>Frequency</th><th>Duration</th><th>Instructions</th></tr></thead><tbody>${rows}</tbody></table>`
  );
}

/** The framed page for a normalised sheet. */
function renderSheet(sheet: RxSheet): PrintPage {
  const facts = sheet.facts
    .filter(([, value]) => value)
    .map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`)
    .join("");
  const controlled = sheet.lines.some((l) => l.flag)
    ? `<div class="band keep">Contains a Schedule X / H1 / NDPS drug: written prescription and register entry required.</div>`
    : "";
  const advice = sheet.advice ? `<h2>Advice</h2><p>${esc(sheet.advice)}</p>` : "";
  const followUp = sheet.followUp ? `<h2>Follow-up</h2><p>${esc(sheet.followUp)}</p>` : "";
  const body = `<dl class="keep">${facts}</dl>${controlled}<h2>℞</h2>${linesHtml(sheet.lines)}`;
  return framedPage(
    { title: sheet.title, letterhead: sheet.letterhead, patient: sheet.patient },
    body,
    `${advice}${followUp}<div class="sig">${signatureSection(sheet.signatures)}</div>`,
  );
}

/** The flag a controlled line prints with, or null. */
function flagOf(schedule: string | null, controlled: boolean): string | null {
  if (controlled) return "NDPS";
  return schedule === "X" || schedule === "H1" ? `Schedule ${schedule}` : null;
}

/** `GET /print-data/opd-prescription/{encounter}` as a framed prescription. */
export function renderOpdPrescription(d: OpdPrescriptionPrintData): PrintPage {
  const followUp = [plain(d.follow_up_instructions), d.follow_up_date].filter(Boolean).join(" · ");
  return renderSheet({
    title: "Prescription",
    letterhead: {
      name: d.hospital_name,
      address: d.hospital_address,
      phone: d.hospital_phone,
      logoUrl: d.hospital_logo_url,
    },
    patient: {
      name: d.patient_name,
      uhid: d.uhid,
      ageSex: [d.age_display, genderLabel(d.gender)].filter(Boolean).join(" / "),
    },
    facts: [
      ["Visit", [d.encounter_date, d.encounter_number].filter(Boolean).join(" · ")],
      ["Doctor", d.doctor_name],
      ["Qualification", d.doctor_qualification],
      ["Reg. no.", d.doctor_registration_number],
      ["Department", d.department],
      ["Diagnosis", d.diagnosis],
      ["ICD", d.icd_codes.join(", ") || null],
    ],
    lines: d.medications.map((m) => ({
      drug: m.generic_name ? `${m.drug_name} (${m.generic_name})` : m.drug_name,
      dose: [m.dose, m.route].filter(Boolean).join(" · "),
      frequency: m.frequency,
      duration: m.duration,
      instructions: instructionsDisplayText(m.instructions),
      flag: flagOf(m.schedule, m.is_controlled),
    })),
    advice: plain(d.advice),
    followUp: followUp || null,
    signatures: d.signatures,
  });
}

/**
 * `GET /print-data/prescription/{encounter}` as a framed prescription. That
 * payload carries no letterhead, so the caller supplies one.
 */
export function renderPrescription(
  d: PrescriptionPrintData,
  letterhead: PrintLetterheadData,
): PrintPage {
  return renderSheet({
    title: "Prescription",
    letterhead,
    patient: {
      name: d.patient_name,
      uhid: d.uhid,
      ageSex: [d.age, genderLabel(d.gender)].filter(Boolean).join(" / "),
    },
    facts: [
      ["Date", d.date],
      ["Doctor", d.doctor_name],
      ["Department", d.department],
      ["Diagnosis", d.diagnosis],
    ],
    lines: d.medications.map((m) => ({
      drug: m.drug_name,
      dose: [m.dosage, m.route].filter(Boolean).join(" · "),
      frequency: m.frequency,
      duration: m.duration,
      instructions: instructionsDisplayText(m.instructions),
      flag: null,
    })),
    advice: plain(d.advice),
    followUp: plain(d.follow_up),
    signatures: d.signatures,
  });
}
