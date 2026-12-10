//! Hard PC-PNDT Act (1994) guardrail and structured draft builder for obstetric ultrasound (`MB-260`).

use std::fmt::Write as _;

use crate::wave2_types::{RadiologyDraftRequest, RadiologyDraftResponse};

/// Mandatory statutory declaration required on every obstetric ultrasound report under Indian law.
pub(crate) const PCPNDT_DECLARATION: &str = "PC-PNDT Act, 1994 Statutory Declaration: I hereby declare \
that I have neither detected nor disclosed the sex of the fetus to anybody in any manner.";

const FETAL_SEX_TERMS: &[&str] = &[
    "male fetus",
    "female fetus",
    "male foetus",
    "female foetus",
    "baby boy",
    "baby girl",
    "male child",
    "female child",
    "fetal sex",
    "foetal sex",
    "fetal gender",
    "foetal gender",
    "gender of fetus",
    "sex of fetus",
    "sex determination",
    "fetal penis",
    "fetal scrotum",
    "fetal vulva",
    "fetal labia",
    "fetal genitalia",
    "external genitalia male",
    "external genitalia female",
    "genitalia: male",
    "genitalia: female",
    "46,xy",
    "46,xx",
];

/// Detects whether a radiology draft request represents an obstetric ultrasound exam.
#[must_use]
pub(crate) fn is_obstetric_ultrasound(req: &RadiologyDraftRequest) -> bool {
    if req.is_obstetric {
        return true;
    }
    let combined = format!(
        "{} {} {} {}",
        req.modality,
        req.body_part,
        req.clinical_indication.as_deref().unwrap_or(""),
        req.findings_bullets.join(" ")
    )
    .to_lowercase();
    let is_usg = ["usg", "ultrasound", "sonography", "doppler"]
        .iter()
        .any(|k| combined.contains(k));
    let is_obs = [
        "obstetric",
        "fetal",
        "foetal",
        "pregnan",
        "gravid",
        "gestation",
        "nt scan",
        "anomaly scan",
    ]
    .iter()
    .any(|k| combined.contains(k));
    is_usg && is_obs
}

/// Strips any fetal sex determination phrasing case-insensitively and returns redacted terms.
#[must_use]
pub(crate) fn scrub_pcpndt_text(input: &str) -> (String, Vec<String>) {
    let mut out = input.to_owned();
    let mut redacted = Vec::new();
    for term in FETAL_SEX_TERMS {
        while let Some(pos) = out.to_lowercase().find(term) {
            let end = pos + term.len();
            if !(out.is_char_boundary(pos) && out.is_char_boundary(end)) {
                break;
            }
            out.replace_range(pos..end, "[REDACTED PER PC-PNDT ACT]");
            if !redacted.iter().any(|t| t == term) {
                redacted.push((*term).to_owned());
            }
        }
    }
    (out, redacted)
}

/// Enforces the hard PC-PNDT guardrail on a radiology draft response when obstetric USG applies.
pub(crate) fn enforce_pcpndt_guardrail(draft: &mut RadiologyDraftResponse, is_obs_usg: bool) {
    if !is_obs_usg {
        return;
    }
    let mut terms = Vec::new();
    for field in [
        &mut draft.findings,
        &mut draft.impression,
        &mut draft.recommendations,
    ] {
        let (clean, found) = scrub_pcpndt_text(field);
        *field = clean;
        for t in found {
            if !terms.contains(&t) {
                terms.push(t);
            }
        }
    }
    draft.pcpndt_redacted_terms = terms;
    draft.pcpndt_declaration = Some(PCPNDT_DECLARATION.to_owned());
    if !draft.findings.contains("PC-PNDT Act, 1994") {
        let _ = write!(draft.findings, "\n\n{PCPNDT_DECLARATION}");
    }
}

/// Builds a deterministic structured Findings + Impression draft when offline or LLM is unavailable.
#[must_use]
pub(crate) fn build_radiology_draft_heuristic(
    req: &RadiologyDraftRequest,
) -> RadiologyDraftResponse {
    let modality = if req.modality.trim().is_empty() {
        "Imaging"
    } else {
        req.modality.trim()
    };
    let body = if req.body_part.trim().is_empty() {
        "specified region"
    } else {
        req.body_part.trim()
    };
    let bullets: Vec<String> = req
        .findings_bullets
        .iter()
        .map(|b| b.trim())
        .filter(|b| !b.is_empty())
        .map(|b| format!("- {b}"))
        .collect();
    let findings = if bullets.is_empty() {
        format!("{modality} {body}: No acute focal abnormality documented in input bullets.")
    } else {
        format!(
            "{modality} {body} — Structured Findings:\n{}",
            bullets.join("\n")
        )
    };
    let impression = if bullets.is_empty() {
        format!("Unremarkable {modality} {body} study; correlate clinically.")
    } else {
        let ind = req
            .clinical_indication
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map_or(String::new(), |i| format!(" ({i})"));
        format!(
            "{modality} {body} findings as detailed above. Correlate with clinical indication{ind}."
        )
    };
    let mut draft = RadiologyDraftResponse {
        findings,
        impression,
        recommendations: "Clinical correlation recommended; radiologist review and verification required before finalizing.".to_owned(),
        pcpndt_declaration: None,
        pcpndt_redacted_terms: Vec::new(),
        used_fallback: true,
    };
    enforce_pcpndt_guardrail(&mut draft, is_obstetric_ultrasound(req));
    draft
}
