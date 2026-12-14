import type { OpdCardPrintData } from "@medbrains/types";
import { describe, expect, it } from "vitest";
import { renderPatientIdCard } from "./patient-id-card";

/** A fictional hospital and patient: nothing here is a real record. */
const CARD: OpdCardPrintData = {
  hospital_name: "Sample Hospital",
  hospital_logo_url: null,
  hospital_name_banner_url: null,
  hospital_address: "1 Example Street, Sample Town",
  hospital_phone: "0000 000 0000",
  hospital_registration_no: "XX/CE/0000/0000",
  patient_name: "Asha Sample",
  uhid: "SH-000123",
  age: "34 Y",
  gender: "female",
  phone: "9000012345",
  address: "4 North Street, Sample Town",
  registered_on: "17-Nov-2026",
  visit: {
    visit_date: "17-Nov-2026",
    visit_time: "10:42",
    department: "General Medicine",
    doctor: "Dr Arun Prakash",
    token_number: "OP-014",
    is_repeat: false,
  },
};

describe("renderPatientIdCard", () => {
  it("heads the card with the hospital's own name and shows small footer attribution", () => {
    const { body } = renderPatientIdCard(CARD);
    expect(body).toContain('<div class="hospital">Sample Hospital</div>');
    expect(body).toContain('<span class="powered">Powered by <strong>MedBrains</strong></span>');
    expect(body.split("</header>")[0]).not.toMatch(/MedBrains/i);
  });

  it("renders the hospital address under the header, table fields with bold UHID and Mobile, and separate Age and Sex cells", () => {
    const { body, css } = renderPatientIdCard(CARD);
    expect(body).toContain('<div class="hospital-address">1 Example Street, Sample Town</div>');
    expect(body).toContain(
      '<tr><th>Name</th><td class="val-name" colspan="3"><span class="name-clamp">Asha Sample</span></td></tr>',
    );
    expect(body).toContain('<tr><th>UHID</th><td class="val-uhid" colspan="3">SH-000123</td></tr>');
    expect(body).toContain(
      '<tr><th>Mobile</th><td class="val-mobile" colspan="3">9000012345</td></tr>',
    );
    expect(body).toContain(
      '<tr><th>Age</th><td class="val-meta">34 Y</td><th class="sub-th">Sex</th><td class="val-meta">Female</td></tr>',
    );
    expect(body).not.toContain("<svg");
    expect(body).toContain("Reg: 17-Nov-2026");
    expect(css).toMatch(/\.val-uhid \{[^}]*font-weight: 700;/);
    expect(css).toMatch(/\.val-mobile \{[^}]*font-weight: 700;/);
    expect(renderPatientIdCard({ ...CARD, hospital_address: null }).body).not.toContain(
      "hospital-address",
    );
  });

  it("handles missing optional patient demographics cleanly with dashes", () => {
    const { body } = renderPatientIdCard({
      ...CARD,
      age: null,
      gender: "",
      phone: "",
      registered_on: "",
    });
    expect(body).toContain('<tr><th>Mobile</th><td class="val-mobile" colspan="3">—</td></tr>');
    expect(body).toContain(
      '<tr><th>Age</th><td class="val-meta">—</td><th class="sub-th">Sex</th><td class="val-meta">—</td></tr>',
    );
    expect(body).not.toContain("Reg:");
  });

  it("is permanent: no token, visit date, doctor, department or patient address, even fetched with a visit", () => {
    const { body } = renderPatientIdCard(CARD);
    for (const absent of [
      "Token",
      "OP-014",
      "10:42",
      "Dr Arun Prakash",
      "General Medicine",
      "Next visit",
      "North Street",
    ]) {
      expect(body).not.toContain(absent);
    }
  });

  it("declares its own CR80 page with no margin", () => {
    expect(renderPatientIdCard(CARD).css).toContain("@page { size: 85.6mm 54mm; margin: 0; }");
  });

  it("clamps a long name to two lines inside a full-width table cell without breaking colspan", () => {
    const long = "Asha Venkatalakshmi Ramasubramanian Sundaravadivelu Chandrasekharan Iyer";
    const { body, css } = renderPatientIdCard({ ...CARD, patient_name: long });
    expect(body).toContain(
      `<td class="val-name" colspan="3"><span class="name-clamp">${long}</span></td>`,
    );
    // Regression: setting display:-webkit-box directly on <td> breaks colspan="3" under table-layout:fixed.
    expect(css).not.toMatch(/\.kv-table td\.val-name \{[^}]*display:\s*-webkit-box/);
    expect(css).toMatch(/\.name-clamp \{[^}]*-webkit-line-clamp: 2;/);
    expect(css).toMatch(/\.kv-table td \{[^}]*text-overflow: ellipsis;/);
    expect(css).toMatch(/\.hospital \{[^}]*text-overflow: ellipsis;/);
  });

  it("escapes what a person typed rather than writing it as markup", () => {
    const { body } = renderPatientIdCard({ ...CARD, patient_name: "<b>O'Brien & Co</b>" });
    expect(body).toContain("&lt;b&gt;O'Brien &amp; Co&lt;/b&gt;");
  });

  it("uses the hospital's logo when set, else its initial in a brand square", () => {
    expect(renderPatientIdCard(CARD).body).toContain('<div class="logo initial">S</div>');
    const withLogo = renderPatientIdCard({ ...CARD, hospital_logo_url: "/logo.png" }).body;
    expect(withLogo).toContain('<img class="logo" src="/logo.png"');
    expect(withLogo).toContain('<div class="logo initial" hidden>S</div>');
  });

  it("shows a separate OPD number only when configured and distinct from UHID", () => {
    const separate = renderPatientIdCard({ ...CARD, opd_number: "1042", opd_date: "15-Aug-2026" });
    expect(separate.body).toContain("Reg: 17-Nov-2026 · OPD 1042 · 15-Aug-2026");

    const sameAsUhid = renderPatientIdCard({ ...CARD, opd_number: CARD.uhid, opd_date: null });
    expect(sameAsUhid.body).not.toContain("OPD ");

    expect(renderPatientIdCard(CARD).body).not.toContain("OPD ");
  });

  it("puts the emblem left and the name banner in place of the typed name", () => {
    const emblem = "data:image/png;base64,AAAA";
    const banner = "data:image/webp;base64,BBBB";
    const { body } = renderPatientIdCard({
      ...CARD,
      hospital_logo_url: emblem,
      hospital_name_banner_url: banner,
    });
    expect(body).toContain(
      `<header class="head"><img class="emblem" src="${emblem}" alt=""><div class="head-text"><div class="head-top"><img class="banner" src="${banner}"`,
    );
    expect(body).toMatch(/<img class="banner" src="data:image\/webp;base64,BBBB" alt="[^"]+">/);
    expect(body).not.toContain('class="hospital"');
  });

  it("keeps the typed name beside the logo when there is no banner", () => {
    const { body, css } = renderPatientIdCard({
      ...CARD,
      hospital_logo_url: "data:image/png;base64,AAAA",
    });
    expect(body).toContain('<main class="card"><header class="head">');
    expect(body).toContain('class="hospital"');
    expect(body).not.toContain('class="banner"');
    expect(css).toContain(".card.with-banner { grid-template-rows: 13mm minmax(0, 1fr) 4.4mm; }");
  });
});
