/**
 * The shared frame of a printed clinical document: A4 (or A5) pages, the
 * hospital letterhead on page 1, the patient's two identifiers and the
 * document's title on every page, and "Page X of Y · printed <time>" in the
 * footer.
 *
 * The browser does the pagination. The running header is a `<thead>`, which
 * Chromium and Firefox repeat on every printed page. The page numbers come from
 * an `@page` margin box. The break rules keep a table row, a medicine line, a
 * heading and its first lines, and the signature block together.
 */
import { esc, PRINT_FONT_FACES, type PrintPage } from "./print-html";
import { HAND_SIGN_CSS } from "./signature-html";

/** The hospital as a printed letterhead shows it. */
export interface PrintLetterheadData {
  name: string;
  address: string | null;
  phone: string | null;
  logoUrl: string | null;
}

/** The two identifiers (IPSG 1) and the demographics every page repeats. */
export interface PrintPatient {
  name: string;
  uhid: string;
  ageSex: string;
}

/** What frames a document: whose it is, which hospital's, and what it is. */
export interface DocumentFrame {
  title: string;
  letterhead: PrintLetterheadData;
  patient: PrintPatient;
  size?: "A4" | "A5";
  /** When it was printed; injected so tests are stable. Defaults to now. */
  printedAt?: Date;
  /** The body draws its own letterhead and title (a React preview copied as HTML). */
  bodyHasHeading?: boolean;
}

/** Page geometry, type and break rules shared by every framed document. */
export function documentCss(size: "A4" | "A5", footer: string): string {
  return `${PRINT_FONT_FACES}
  @page { size: ${size}; margin: 14mm 12mm 16mm;
    @bottom-center { content: "Page " counter(page) " of " counter(pages) " · ${footer}"; font: 9px sans-serif; color: #525252; } }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font: 12.5px/1.5 "MedBrains Sans", system-ui, sans-serif; color: #161616; overflow-wrap: break-word; }
  table.frame { width: 100%; border-collapse: collapse; }
  table.frame > thead { display: table-header-group; }
  .run { display: flex; justify-content: space-between; gap: 12px; font-size: 10.5px; color: #525252;
    border-bottom: 1px solid #c6c6c6; padding-bottom: 4px; margin-bottom: 10px; }
  .run b { color: #161616; }
  .lh { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #161616; padding-bottom: 8px; margin-bottom: 10px; }
  .lh img { width: 56px; height: 56px; object-fit: contain; }
  .lh-name { font-size: 18px; font-weight: 700; }
  .lh-sub { font-size: 11px; color: #525252; }
  h1 { font-size: 15px; font-weight: 600; margin: 4px 0 10px; }
  h2 { font-size: 13px; font-weight: 600; margin: 14px 0 4px; break-after: avoid; }
  p { orphans: 2; widows: 2; }
  dl { display: grid; grid-template-columns: 34mm 1fr; gap: 2px 10px; }
  dt { color: #525252; font-weight: 600; }
  table.rows { width: 100%; border-collapse: collapse; margin: 6px 0; }
  table.rows thead { display: table-header-group; }
  table.rows th { text-align: left; font-size: 10px; text-transform: uppercase; color: #525252; border-bottom: 2px solid #161616; padding: 4px 6px; white-space: nowrap; }
  table.rows td { padding: 5px 6px; border-bottom: 1px solid #e0e0e0; vertical-align: top; }
  table.rows .num { text-align: right; white-space: nowrap; }
  tr, img, svg, .keep { break-inside: avoid; }
  .closing { break-inside: avoid; break-before: avoid; }
  .band { border: 1px solid #da1e28; color: #a2191f; font-weight: 600; padding: 4px 8px; margin: 6px 0; }
  .fine { font-size: 10px; color: #525252; }
  .sig { margin-top: 16px; padding-top: 6px; border-top: 2px solid #8d8d8d; max-width: 320px; }
  .sigimg { display: block; max-height: 56px; max-width: 200px; }
  .verify-qr svg { width: 72px; height: 72px; }
  ${HAND_SIGN_CSS}
  @media screen { body { padding: 24px; } }`;
}

/** The letterhead block for page 1: emblem (when set), name, address and phone. */
export function letterheadHtml(lh: PrintLetterheadData): string {
  const logo = lh.logoUrl ? `<img src="${esc(lh.logoUrl)}" alt="${esc(lh.name)} logo"/>` : "";
  const sub = [lh.address, lh.phone ? `Tel: ${lh.phone}` : null].filter(Boolean).join(" · ");
  const subHtml = sub ? `<div class="lh-sub">${esc(sub)}</div>` : "";
  return `<div class="lh keep">${logo}<div><div class="lh-name">${esc(lh.name)}</div>${subHtml}</div></div>`;
}

/** The band repeated at the top of every page: hospital, title, then name, UHID, age/sex. */
function runningHeader(frame: DocumentFrame): string {
  const p = frame.patient;
  return (
    `<div class="run"><span>${esc(frame.letterhead.name)} · ${esc(frame.title)}</span>` +
    `<span><b>${esc(p.name)}</b> · UHID <b>${esc(p.uhid)}</b>${p.ageSex ? ` · ${esc(p.ageSex)}` : ""}</span></div>`
  );
}

/** The printed time in the browser's zone and locale, its zone named. */
export function printedAtLabel(at: Date): string {
  const when = new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return `printed ${when.format(at)}`;
}

/**
 * The framed page: running header on every page, letterhead and title on the
 * first, then `body`. `closing` (the signature block and the lines before it)
 * is kept together so a signature never starts a page alone.
 */
export function framedPage(frame: DocumentFrame, body: string, closing: string): PrintPage {
  const footer = printedAtLabel(frame.printedAt ?? new Date()).replace(/"/g, "'");
  return {
    css: documentCss(frame.size ?? "A4", footer),
    body:
      `<table class="frame"><thead><tr><td>${runningHeader(frame)}</td></tr></thead>` +
      `<tbody><tr><td>${frame.bodyHasHeading ? "" : `${letterheadHtml(frame.letterhead)}<h1>${esc(frame.title)}</h1>`}` +
      `${body}<div class="closing">${closing}</div></td></tr></tbody></table>`,
  };
}

/**
 * Prints an on-screen preview inside the frame: running patient header on every
 * page, page numbers, break rules, plus the preview's own `css`. Returns false
 * when the browser blocked the print window.
 */
export function printFramed(frame: DocumentFrame, contentHtml: string, css: string): boolean {
  const page = framedPage({ ...frame, bodyHasHeading: true }, contentHtml, "");
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) return false;
  win.document.write(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(frame.title)} — ${esc(frame.patient.name)}</title>` +
      `<style>${page.css}</style>${css}</head><body>${page.body}` +
      `<script>window.onload=function(){document.fonts.ready.then(function(){window.print();window.close();});};</script>` +
      `</body></html>`,
  );
  win.document.close();
  return true;
}
