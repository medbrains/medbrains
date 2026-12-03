/**
 * What the OPD visit summary takes from the visit's signed consultation note:
 * its SOAP sections, its signer in words, and the visit's calendar day.
 */
import type { Note, Vital } from "@medbrains/types";
import { NOT_SIGNED, signedInWords } from "@/components/PrintSignatureBlock";
import { htmlToPlainText } from "@/lib/text-shape";

/** The SOAP sections a summary prints, in order, with their printed labels. */
export const SOAP_SECTIONS = [
  ["subjective", "Chief Complaint"],
  ["objective", "Examination"],
  ["assessment", "Assessment"],
  ["plan", "Plan"],
] as const;

/** The latest signed, readable consultation note: drafts and withheld notes never print. */
export function signedConsultation(notes: Note[]): Note | undefined {
  return [...notes]
    .reverse()
    .find(
      (n) =>
        n.note_type_code === "consultation" &&
        !n.amends_note_id &&
        n.status === "signed" &&
        !n.withheld,
    );
}

/** A date-only visit date is the hospital's calendar day, not UTC midnight. */
export function visitDay(visitDate: string): Date {
  return new Date(visitDate.length === 10 ? `${visitDate}T00:00` : visitDate);
}

/** The summary's signature line: the note's signer in words, or "Not signed. Draft". */
export function noteSignature(note: Note | undefined): string {
  if (!note?.signed_at) return `${NOT_SIGNED}. Draft: not for legal or clinical use.`;
  return signedInWords({
    signer_name: note.author_name,
    signer_registration: note.author_registration,
    signed_at: note.signed_at,
    display_image_url: null,
    display_block: null,
    verify_ref: note.id,
    verify_url: null,
    legal_class: "clinical",
  });
}

/** The most recently recorded vitals set, whatever order the list arrived in. */
export function newestVitals(vitals: Vital[]): Vital | null {
  return vitals.reduce<Vital | null>(
    (newest, v) => (!newest || v.recorded_at > newest.recorded_at ? v : newest),
    null,
  );
}

/** A SOAP section of the note as plain words: the editor stores rich-text HTML. */
export function plainSection(note: Note | undefined, code: string): string | undefined {
  const html = note?.sections.find((s) => s.code === code)?.text;
  return html ? htmlToPlainText(html).trim() || undefined : undefined;
}

/**
 * The app's own stylesheets for the print popup. The preview's classes are
 * hashed CSS-module names, so a hand-written popup stylesheet never matched
 * them and the summary printed unstyled.
 */
export function appStyleSheets(): string {
  return Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((node) => node.outerHTML)
    .join("");
}
