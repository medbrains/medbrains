/**
 * A document's signers as print-window HTML: the signer's image or the words
 * "Signed in MedBrains by …", the verify ref and the QR to the public check.
 * Shared by the generic sheet and the curated layouts.
 */
import type { PrintSignatureData } from "@medbrains/types";
import { signedInWords } from "@/components/PrintSignatureBlock";
import { esc } from "./print-html";
import { qrSvgMarkup } from "./qr-svg";

/**
 * A signature's public check link, drawn as the QR an outsider scans (an
 * insurer, a court, another hospital), not printed as a URL nobody types.
 * Markup from `qrSvgMarkup`, as the bill print does, because this path writes
 * an HTML string into a popup rather than mounting React.
 */
export function verifyQrHtml(url: string): string {
  const svg = qrSvgMarkup(url, 88);
  return `<div class="verify-qr">${svg}<p>Scan to check this document is unchanged</p></div>`;
}

/**
 * A document's signers as a signature block: their image or the words, who,
 * when, and the QR to the public check. Never the raw fields, which carry
 * user ids and the image as a page of text. A saved record nobody signed in
 * MedBrains prints lines for a hand signature instead (owner, 2026-12-03).
 */
export function signatureSection(signatures: PrintSignatureData[]): string {
  const body = signatures.length === 0 ? handSignatureHtml() : signatures.map(signerHtml).join("");
  return `<section><h2>Signatures</h2>${body}</section>`;
}

/** One signer: image if they set one, then the words, the verify ref and the QR. */
function signerHtml(sig: PrintSignatureData): string {
  const image = sig.display_image_url
    ? `<img class="sigimg" src="${esc(sig.display_image_url)}" alt="Signature of ${esc(sig.signer_name ?? "the signer")}"/>`
    : "";
  const qr = sig.verify_url ? verifyQrHtml(sig.verify_url) : "";
  return `<div class="block">${image}<p>${esc(signedInWords(sig))}</p><p class="tick">Verify: ${esc(sig.verify_ref)}</p>${qr}</div>`;
}

/** Layout for the hand-signature block, added to every print window's styles. */
export const HAND_SIGN_CSS = `
  .hand { break-inside: avoid; margin-top: 12px; max-width: 360px; }
  .hand-row { display: flex; align-items: flex-end; gap: 8px; margin: 14px 0 0; }
  .hand-line { flex: 1; border-bottom: 1px solid currentColor; min-height: 22px; }
  .hand-seal { width: 32mm; height: 32mm; border: 1px dashed currentColor; margin-top: 14px;
    display: flex; align-items: center; justify-content: center; font-size: 10px; }
`;

/** Lines for the doctor's hand signature and the time, and a box for the seal. */
export function handSignatureHtml(): string {
  return (
    `<div class="hand keep"><div class="hand-row"><span>Doctor's signature</span><span class="hand-line"></span></div>` +
    `<div class="hand-row"><span>Date &amp; time</span><span class="hand-line"></span></div>` +
    `<div class="hand-seal">Seal</div></div>`
  );
}
