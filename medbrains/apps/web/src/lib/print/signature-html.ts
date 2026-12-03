/**
 * A document's signers as print-window HTML: the signer's image or the words
 * "Signed in MedBrains by …", the verify ref and the QR to the public check.
 * Shared by the generic sheet and the curated layouts.
 */
import type { PrintSignatureData } from "@medbrains/types";
import { NOT_SIGNED, signedInWords } from "@/components/PrintSignatureBlock";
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
 * user ids and the image as a page of text. Unsigned says so.
 */
export function signatureSection(signatures: PrintSignatureData[]): string {
  const body =
    signatures.length === 0
      ? `<p><strong>${NOT_SIGNED}</strong>. Draft: not for legal or clinical use.</p>`
      : signatures.map(signerHtml).join("");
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
