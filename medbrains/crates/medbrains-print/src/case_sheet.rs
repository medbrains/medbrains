//! The visit's clinical-notes case sheet on paper: one block per note,
//! headed by who wrote it and when, signed, addenda beneath it, notes in
//! error struck through.

pub(crate) const CASE_SHEET_HTML: &str = r#"{% extends "base.html" %}
{% block running_identity %}Case sheet · {{ sheet.patient_name }} · UHID {{ sheet.uhid }}{% if sheet.age %} · {{ sheet.age }}{% endif %}{% if sheet.gender %} · {{ sheet.gender }}{% endif %}{% endblock running_identity %}
{% block content %}
<h2 class="brand" style="margin-bottom:2px;">CASE SHEET — CLINICAL NOTES</h2>
<table style="margin-bottom:8px;"><tr>
  <td>
    <div><strong>{{ sheet.visit_kind }}:</strong> {% if sheet.visit_number %}<span class="mono">{{ sheet.visit_number }}</span>{% endif %}{% if sheet.visit_date %} · {{ sheet.visit_date }}{% endif %}</div>
    {% if sheet.department %}<div><strong>Department:</strong> {{ sheet.department }}</div>{% endif %}
  </td>
  <td class="right">
    <div><strong>Patient:</strong> {{ sheet.patient_name }}{% if sheet.age %} · {{ sheet.age }}{% endif %}{% if sheet.gender %} · {{ sheet.gender }}{% endif %}</div>
    <div><strong>UHID:</strong> <span class="mono">{{ sheet.uhid }}</span></div>
  </td>
</tr></table>
{% if sheet.notes | length == 0 %}<p class="muted">No notes on this visit.</p>{% endif %}
{% for n in sheet.notes %}
<div style="margin-top:10px;{% if n.addendum %}margin-left:18px;border-left:2px solid #999;padding-left:8px;{% else %}border-top:1px solid #ccc;padding-top:6px;{% endif %}">
  <div style="break-after:avoid;{% if n.in_error %}text-decoration:line-through;{% endif %}">
    <strong>{{ n.title }}</strong> — {{ n.author }}, {{ n.role }}{% if n.registration %}, Reg. {{ n.registration }}{% endif %}{% if n.department %}, {{ n.department }}{% endif %}
  </div>
  <div class="muted small" style="break-after:avoid;">
    Care at {{ n.service_at }}{% if not n.awaiting_signature %} ·
    {% if n.recorded %}Recorded{% else %}Signed{% endif %} {{ n.signed_at }}{% endif %}{% if n.revised %} · revised{% endif %}
    {% if n.cosign %} · {{ n.cosign }}{% endif %}
  </div>
  {% if n.in_error %}<div class="small" style="color:#C8102E;">ENTERED IN ERROR — {{ n.in_error_reason }}</div>{% endif %}
  {% if n.late_entry_reason %}<div class="small">Late entry: {{ n.late_entry_reason }}</div>{% endif %}
  <div{% if n.in_error %} style="text-decoration:line-through;opacity:0.6;"{% endif %}>
  {% for s in n.sections %}
    <div style="margin-top:4px;"><div class="small section-title" style="text-transform:uppercase;font-weight:700;">{{ s.title }}</div>
    {% for line in s.lines %}<div>{{ line }}</div>{% endfor %}
    {% for p in s.paragraphs %}<div>{{ p }}</div>{% endfor %}
    </div>
  {% endfor %}
  </div>
  {% if n.signature %}<div class="small" style="margin-top:4px;break-before:avoid;">Signed in MedBrains by <strong>{{ n.signature.signer_name }}</strong>{% if n.signature.signer_registration %}, Reg. no. {{ n.signature.signer_registration }}{% endif %} · {% if n.signature.signed_at_local %}{{ n.signature.signed_at_local }}{% else %}{{ n.signed_at }}{% endif %}</div>{% endif %}
  {% if n.awaiting_signature %}<table style="margin-top:10px;break-inside:avoid;break-before:avoid;"><tr>
    <td style="border:none;">Doctor's signature ________________________</td>
    <td style="border:none;">Date &amp; time ____________________</td>
    <td class="muted small" style="border:1px solid #999;width:90px;height:56px;text-align:center;vertical-align:middle;">Seal</td>
  </tr></table>{% endif %}
</div>
{% endfor %}
{% endblock content %}"#;

pub(crate) const CASE_SHEET_SAMPLE: &str = r#"{
  "sheet": {
    "patient_name": "R. Kumar", "uhid": "ACMS-2026-00412", "age": "52 yrs", "gender": "male",
    "visit_kind": "OPD visit", "visit_number": "OPD-20261005-0031", "visit_date": "05 Oct 2026",
    "department": "General Medicine",
    "notes": [
      { "title": "Consultation", "author": "Dr. A. Rao", "role": "doctor", "registration": "TN-12345",
        "department": "General Medicine", "service_at": "05 Oct 2026 10:42", "signed_at": "05 Oct 2026 10:58",
        "recorded": false, "revised": false, "in_error": false, "addendum": false,
        "cosign": "Countersigned by Dr. S. Iyer 05 Oct 2026 12:10",
        "signature": { "signer_name": "Dr. A. Rao", "signer_registration": "TN-12345",
          "signed_at": "2026-10-05T05:28:00+00:00", "signed_at_local": "05 Oct 2026, 10:58 IST",
          "verify_ref": "5f0c2d1e-0000-4000-8000-000000000001" },
        "sections": [
          { "title": "History", "lines": ["HPI: Cough for three weeks", "Past medical: Diabetes (controlled)"], "paragraphs": [] },
          { "title": "Plan", "lines": [], "paragraphs": ["Chest X-ray", "Review with report"] }
        ] },
      { "title": "Addendum", "author": "Dr. A. Rao", "role": "doctor", "registration": "TN-12345",
        "department": "General Medicine", "service_at": "05 Oct 2026 16:20", "signed_at": "05 Oct 2026 16:25",
        "recorded": false, "revised": false, "in_error": false, "addendum": true,
        "sections": [ { "title": "Addendum", "lines": [], "paragraphs": ["CXR normal"] } ] },
      { "title": "Progress", "author": "Dr. A. Rao", "role": "doctor", "registration": "TN-12345",
        "department": "General Medicine", "service_at": "06 Oct 2026 09:15",
        "recorded": false, "revised": false, "in_error": false, "addendum": false,
        "awaiting_signature": true,
        "sections": [ { "title": "Plan", "lines": [], "paragraphs": ["Continue antibiotics"] } ] }
    ]
  },
  "watermark": "",
  "document_number": "CS-NOTES-20261005-0001"
}"#;

#[cfg(test)]
mod tests {
    use super::{CASE_SHEET_HTML, CASE_SHEET_SAMPLE};

    #[test]
    fn a_signed_note_prints_who_signed_it_and_an_unsigned_one_does_not()
    -> Result<(), Box<dyn std::error::Error>> {
        let ctx: serde_json::Value = serde_json::from_str(CASE_SHEET_SAMPLE)?;
        let html = crate::engine::render_html(CASE_SHEET_HTML, &ctx)?;
        assert!(html.contains(
            "Signed in MedBrains by <strong>Dr. A. Rao</strong>, Reg. no. TN-12345 · 05 Oct 2026, 10:58 IST"
        ));
        assert_eq!(
            html.matches("Signed in MedBrains").count(),
            1,
            "the addendum carries none"
        );
        Ok(())
    }

    #[test]
    fn an_unsigned_note_prints_a_block_to_sign_by_hand() -> Result<(), Box<dyn std::error::Error>> {
        let ctx: serde_json::Value = serde_json::from_str(CASE_SHEET_SAMPLE)?;
        let html = crate::engine::render_html(CASE_SHEET_HTML, &ctx)?;
        assert_eq!(
            html.matches("Doctor's signature").count(),
            1,
            "only the unsigned note"
        );
        assert!(html.contains("Date &amp; time") && html.contains(">Seal<"));
        assert!(
            !html.contains("Awaiting signature"),
            "no label that reads as a defect"
        );
        assert!(!html.contains("Reg. no. ____") && !html.contains("Name ____"));
        Ok(())
    }

    type Outcome = Result<String, Box<dyn std::error::Error>>;

    /// The sample sheet with one note long enough to run over several A4 pages.
    fn long_sheet() -> Outcome {
        let mut ctx: serde_json::Value = serde_json::from_str(CASE_SHEET_SAMPLE)?;
        let sections: Vec<serde_json::Value> = (1..=40)
            .map(|i| {
                serde_json::json!({ "title": format!("Section {i}"), "lines": [],
                    "paragraphs": vec!["Cough for three weeks, worse at night, no haemoptysis."; 4] })
            })
            .collect();
        ctx["sheet"]["notes"][0]["sections"] = serde_json::Value::Array(sections);
        ctx["generated_at"] = serde_json::json!("05 Oct 2026, 17:10 IST");
        Ok(crate::engine::render_html(CASE_SHEET_HTML, &ctx)?)
    }

    #[test]
    fn every_page_names_the_patient_and_counts_its_pages() -> Result<(), Box<dyn std::error::Error>>
    {
        let html = long_sheet()?;
        assert!(html.contains(
            r#"@top-left { content: "Case sheet · R. Kumar · UHID ACMS-2026-00412 · 52 yrs · male";"#
        ));
        assert!(html.contains(
            r#"content: "Page " counter(page) " of " counter(pages) " · printed 05 Oct 2026, 17:10 IST";"#
        ));
        assert_eq!(
            html.matches("section-title").count(),
            40 + 1 + 1 + 1,
            "titles keep with text"
        );
        Ok(())
    }
}
