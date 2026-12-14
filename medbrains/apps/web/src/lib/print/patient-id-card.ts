import { blue, ink } from "@medbrains/design-system";
import type { OpdCardPrintData } from "@medbrains/types";
import { esc, genderLabel, PRINT_FONT_FACES, type PrintPage } from "./print-html";
import { qrSvgMarkup } from "./qr-svg";

/**
 * The patient ID card: a single-sided CR80 card (85.6 x 54 mm, the size of a
 * bank card) the patient keeps for good.
 *
 * Layout: hospital logo/name (or emblem + banner) with hospital address directly
 * underneath; a two-column Label | Value table on the left with bold UHID and
 * bold Mobile beside a scannable QR code on the right; and a slim footer with
 * registration date, conditional OPD number (only when distinct from UHID), and
 * a small "Powered by MedBrains" credit.
 *
 * Permanent, so nothing that changes per visit: no token, visit date, doctor or
 * department, and no clinical field, because the card is shown at every counter.
 */

/** The card's colours, from the design tokens. */
const COLOUR = {
  brand: blue[5],
  brandSoft: blue[0],
  brandBorder: blue[1],
  ink: ink[10],
  muted: ink[7],
  surface: ink[1],
  line: ink[2],
  edge: ink[3],
  paper: ink[0],
};

/** The logo if set, else the hospital's initial in a brand-blue square. */
function logo(data: OpdCardPrintData): string {
  const initial = `<div class="logo initial">${esc(data.hospital_name.trim().charAt(0).toUpperCase() || "H")}</div>`;
  if (!data.hospital_logo_url) return initial;
  // A logo that fails to load gives way to the initial rather than a gap.
  return (
    `<img class="logo" src="${esc(data.hospital_logo_url)}" alt="" ` +
    `onerror="this.nextElementSibling.hidden=false;this.remove()">` +
    initial.replace('<div class="logo initial">', '<div class="logo initial" hidden>')
  );
}

/** The hospital's address line under the logo/name when configured. */
function hospitalAddressLine(data: OpdCardPrintData): string {
  const address = data.hospital_address?.trim();
  if (!address) return "";
  return `<div class="hospital-address">${esc(address)}</div>`;
}

/**
 * The header: hospital emblem + name banner (or logo + hospital name), a
 * compact "Patient ID" badge on the right, and the hospital address directly
 * underneath when configured.
 */
function header(data: OpdCardPrintData): string {
  const address = hospitalAddressLine(data);
  if (data.hospital_name_banner_url) {
    const emblem = data.hospital_logo_url
      ? `<img class="emblem" src="${esc(data.hospital_logo_url)}" alt="">`
      : "";
    return (
      `<header class="head">${emblem}<div class="head-text">` +
      `<div class="head-top"><img class="banner" src="${esc(data.hospital_name_banner_url)}" alt="${esc(data.hospital_name)}">` +
      `<span class="kind">Patient ID</span></div>${address}</div></header>`
    );
  }
  return (
    `<header class="head">${logo(data)}<div class="head-text">` +
    `<div class="head-top"><div class="hospital">${esc(data.hospital_name)}</div>` +
    `<span class="kind">Patient ID</span></div>${address}</div></header>`
  );
}

/**
 * Separate hospital OPD number when configured and distinct from UHID.
 * Hospitals using one-number mode (`mode = "uhid"`) leave `opd_number` empty,
 * so no duplicate OPD label appears.
 */
function distinctOpdText(data: OpdCardPrintData): string {
  const opd = data.opd_number?.trim();
  if (!opd || opd === data.uhid.trim()) return "";
  return [`OPD ${opd}`, data.opd_date].filter(Boolean).join(" · ");
}

/** Two-column Label | Value table on the left beside a scannable UHID QR code. */
function identity(data: OpdCardPrintData): string {
  const age = data.age?.trim() || "—";
  const sex = genderLabel(data.gender) || "—";
  const mobile = data.phone?.trim() || "—";
  return (
    `<section class="body"><table class="kv-table">` +
    `<tr><th>Name</th><td class="val-name" colspan="3">${esc(data.patient_name)}</td></tr>` +
    `<tr><th>UHID</th><td class="val-uhid" colspan="3">${esc(data.uhid)}</td></tr>` +
    `<tr><th>Mobile</th><td class="val-mobile" colspan="3">${esc(mobile)}</td></tr>` +
    `<tr><th>Age</th><td class="val-meta">${esc(age)}</td><th class="sub-th">Sex</th><td class="val-meta">${esc(sex)}</td></tr>` +
    `</table><div class="qr-col">` +
    `<div class="qr" role="img" aria-label="QR code of UHID ${esc(data.uhid)}">` +
    `${qrSvgMarkup(data.uhid, 160)}</div><span class="qr-hint">Scan UHID</span></div></section>`
  );
}

/** Bottom strip: registration date, optional separate OPD number, and subtle attribution. */
function footer(data: OpdCardPrintData): string {
  const reg = data.registered_on?.trim() ? `Reg: ${data.registered_on.trim()}` : "";
  const left = [reg, distinctOpdText(data)].filter(Boolean).join(" · ");
  return (
    `<footer class="foot"><span class="foot-meta">${esc(left || "")}</span>` +
    `<span class="powered">Powered by <strong>MedBrains</strong></span></footer>`
  );
}

/**
 * A fixed CR80 grid inside a 2.6 mm safe area so nothing overflows with real
 * patient data. Long names clamp to two lines; UHID and Mobile render in bold
 * monospace; the QR stays black-on-white at 16.5 mm with quiet zone so scanners
 * read it reliably.
 */
const ID_CARD_CSS = `${PRINT_FONT_FACES}
  @page { size: 85.6mm 54mm; margin: 0; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 85.6mm; height: 54mm; overflow: hidden; background: ${COLOUR.paper}; }
  body { font-family: "MedBrains Sans", "IBM Plex Sans", Arial, sans-serif; color: ${COLOUR.ink}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .card { width: 85.6mm; height: 54mm; padding: 2.2mm 2.6mm 1.8mm 2.6mm; display: grid; grid-template-rows: 11.5mm minmax(0, 1fr) 4.4mm; border: 0.3mm solid ${COLOUR.edge}; border-radius: 2.5mm; overflow: hidden; }
  .card.with-banner { grid-template-rows: 12.8mm minmax(0, 1fr) 4.4mm; }
  .head { display: flex; align-items: center; gap: 1.8mm; min-width: 0; padding-bottom: 1.2mm; border-bottom: 0.45mm solid ${COLOUR.brand}; }
  .head-text { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; gap: 0.4mm; }
  .head-top { display: flex; align-items: center; justify-content: space-between; gap: 1.4mm; min-width: 0; }
  .logo { width: 7.2mm; height: 7.2mm; flex: none; object-fit: contain; border-radius: 1mm; }
  .emblem { flex: none; height: 9.2mm; max-width: 11mm; object-fit: contain; }
  .banner { flex: 1 1 auto; min-width: 0; height: 5.2mm; max-width: 50mm; object-fit: contain; object-position: left center; }
  .initial { display: grid; place-items: center; background: ${COLOUR.brand}; color: ${COLOUR.paper}; font-weight: 700; font-size: 3.8mm; }
  .initial[hidden] { display: none; }
  .hospital { font-size: 3.3mm; font-weight: 700; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hospital-address { font-size: 1.85mm; line-height: 1.15; color: ${COLOUR.muted}; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .kind { flex: none; font-size: 1.75mm; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: ${COLOUR.brand}; background: ${COLOUR.brandSoft}; border: 0.2mm solid ${COLOUR.brandBorder}; padding: 0.4mm 1.1mm; border-radius: 0.7mm; }
  .body { display: grid; grid-template-columns: minmax(0, 1fr) 17.5mm; column-gap: 2mm; align-items: center; min-height: 0; padding: 1.2mm 0; }
  .kv-table { width: 100%; border-collapse: collapse; border: 0.25mm solid ${COLOUR.line}; table-layout: fixed; }
  .kv-table tr + tr th, .kv-table tr + tr td { border-top: 0.2mm solid ${COLOUR.line}; }
  .kv-table th { width: 13mm; text-align: left; font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 1.95mm; font-weight: 600; color: ${COLOUR.muted}; background: ${COLOUR.surface}; padding: 1.1mm 1.3mm; border-right: 0.2mm solid ${COLOUR.line}; white-space: nowrap; }
  .kv-table th.sub-th { width: 9.5mm; border-left: 0.2mm solid ${COLOUR.line}; }
  .kv-table td { padding: 1mm 1.5mm; color: ${COLOUR.ink}; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kv-table td.val-name { font-size: 2.75mm; font-weight: 700; line-height: 1.15; white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  .kv-table td.val-uhid { font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 3.35mm; font-weight: 700; background: ${COLOUR.brandSoft}; letter-spacing: 0.02em; }
  .kv-table td.val-mobile { font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 2.95mm; font-weight: 700; letter-spacing: 0.01em; }
  .kv-table td.val-meta { font-size: 2.45mm; font-weight: 600; }
  .qr-col { display: flex; flex-direction: column; align-items: center; gap: 0.6mm; }
  .qr { width: 16.5mm; height: 16.5mm; padding: 0.5mm; border: 0.2mm solid ${COLOUR.line}; border-radius: 0.9mm; background: ${COLOUR.paper}; }
  .qr svg { display: block; width: 100%; height: 100%; }
  .qr-hint { font-size: 1.65mm; font-weight: 600; color: ${COLOUR.muted}; text-transform: uppercase; letter-spacing: 0.04em; }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 2mm; padding-top: 0.9mm; border-top: 0.2mm solid ${COLOUR.line}; font-size: 1.75mm; color: ${COLOUR.muted}; }
  .foot-meta { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .powered { flex: none; font-size: 1.75mm; font-weight: 600; color: ${COLOUR.muted}; }
  .powered strong { color: ${COLOUR.brand}; font-weight: 700; }
`;

/** The ID card for `data`, on its own CR80 page. */
export function renderPatientIdCard(data: OpdCardPrintData): PrintPage {
  return {
    css: ID_CARD_CSS,
    body: `<main class="card${data.hospital_name_banner_url ? " with-banner" : ""}">${header(data)}${identity(data)}${footer(data)}</main>`,
  };
}
