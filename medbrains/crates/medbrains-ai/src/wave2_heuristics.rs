//! Deterministic TPA pre-auth scrubbing (`MB-258`) and IPD revenue leakage checks (`MB-259`).

use uuid::Uuid;

use crate::wave2_types::{
    ClinicalChargeEvent, IpdLeakageAuditReport, PreauthScrubReport, TpaPreauthScrubRequest,
    UnbilledLeakageItem,
};

const REQUIRED_TPA_DOCS: &[(&str, &str)] = &[
    ("id", "Government photo ID / patient KYC"),
    ("policy", "Active insurance policy card / e-card"),
    ("notes", "Treating doctor clinical notes & admission advice"),
    (
        "investigation",
        "Supporting lab or imaging investigation report",
    ),
];

/// Computes deterministic TPA pre-auth checklist, room-rent cap, and IRDAI 3-hour SLA risks.
#[must_use]
pub(crate) fn build_preauth_scrub_heuristic(req: &TpaPreauthScrubRequest) -> PreauthScrubReport {
    let mut missing = Vec::new();
    let mut gaps = Vec::new();
    let mut score: i32 = 100;

    if req.icd10_codes.is_empty() {
        missing.push("Primary ICD-10 diagnosis code is missing".to_owned());
        score -= 20;
    }
    if req.diagnosis_summary.trim().len() < 12 {
        gaps.push(
            "Diagnosis summary is too brief to demonstrate inpatient medical necessity".to_owned(),
        );
        score -= 15;
    }
    if req.proposed_procedure.trim().is_empty() {
        gaps.push("Proposed line of treatment / procedure is not specified".to_owned());
        score -= 15;
    }

    let docs_lower: Vec<String> = req
        .attached_documents
        .iter()
        .map(|d| d.to_lowercase())
        .collect();
    for (needle, label) in REQUIRED_TPA_DOCS {
        if !docs_lower.iter().any(|d| d.contains(needle)) {
            missing.push(format!("Attach {label}"));
            score -= 8;
        }
    }

    let room_rent_risk = evaluate_room_rent_risk(req, &mut score);
    let irdai_sla_warning = evaluate_irdai_sla(req.hours_since_admission_or_request, &mut score);
    let readiness_score = u8::try_from(score.clamp(10, 100)).unwrap_or(50);
    let risk_level = if readiness_score < 60 || room_rent_risk.is_some() {
        "high"
    } else if readiness_score < 85 || irdai_sla_warning.is_some() {
        "medium"
    } else {
        "low"
    };

    PreauthScrubReport {
        readiness_score,
        risk_level: risk_level.to_owned(),
        missing_checklist_items: missing,
        room_rent_risk,
        irdai_sla_warning,
        medical_necessity_gaps: gaps,
        suggested_justification: format_preauth_justification(req),
        used_fallback: true,
    }
}

/// Checks whether the selected room rate exceeds the policy room-rent cap (proportionate deduction risk).
fn evaluate_room_rent_risk(req: &TpaPreauthScrubRequest, score: &mut i32) -> Option<String> {
    let (Some(cap), Some(selected)) = (
        req.policy_room_rent_cap_per_day,
        req.selected_room_rate_per_day,
    ) else {
        return None;
    };
    if selected > cap && cap > 0.0 {
        *score -= 15;
        let ratio = ((selected - cap) / selected) * 100.0;
        let room = req.room_category.as_deref().unwrap_or("selected room");
        return Some(format!(
            "Room rate ({selected:.0}/day in {room}) exceeds policy cap ({cap:.0}/day): \
             proportionate deduction risk (~{ratio:.0}% on associated hospital charges). \
             Document written patient room-upgrade consent or move within cap."
        ));
    }
    None
}

/// Evaluates IRDAI cashless authorisation turnaround window (1h initial / 3h final discharge SLA).
fn evaluate_irdai_sla(hours_elapsed: Option<f64>, score: &mut i32) -> Option<String> {
    let h = hours_elapsed?;
    if h >= 3.0 {
        *score -= 15;
        Some(format!(
            "IRDAI 3-hour cashless discharge SLA exceeded ({h:.1}h elapsed) — escalate immediately \
             with TPA grievance desk and preserve timestamped submission log."
        ))
    } else if h >= 2.0 {
        *score -= 8;
        Some(format!(
            "Approaching IRDAI 3-hour SLA ({h:.1}h elapsed) — submit complete packet now to avoid \
             query delay."
        ))
    } else {
        None
    }
}

/// Builds a concise, editable TPA medical-necessity draft from supplied facts.
fn format_preauth_justification(req: &TpaPreauthScrubRequest) -> String {
    let icd = if req.icd10_codes.is_empty() {
        "ICD-10 pending clinician coding".to_owned()
    } else {
        req.icd10_codes.join(", ")
    };
    let dx = if req.diagnosis_summary.trim().is_empty() {
        "acute inpatient condition"
    } else {
        req.diagnosis_summary.trim()
    };
    let proc_name = if req.proposed_procedure.trim().is_empty() {
        "inpatient medical management and monitoring"
    } else {
        req.proposed_procedure.trim()
    };
    format!(
        "Patient requires inpatient admission for {dx} ({icd}) with planned {proc_name}. \
         Inpatient care is medically necessary for continuous monitoring, IV therapy, and \
         timely clinical intervention that cannot be safely managed on an outpatient basis."
    )
}

/// Cross-checks performed OT/ICU/MAR/consumable/lab events against billed invoice descriptions.
#[must_use]
pub(crate) fn audit_ipd_leakage_heuristic(
    admission_id: Uuid,
    performed: &[ClinicalChargeEvent],
    billed_items: &[String],
) -> IpdLeakageAuditReport {
    let billed_lower: Vec<String> = billed_items
        .iter()
        .map(|s| normalize_token(s))
        .filter(|s| !s.is_empty())
        .collect();

    let mut flagged = Vec::new();
    for ev in performed.iter().take(120) {
        if !event_matches_billed(&ev.description, &billed_lower) {
            flagged.push(UnbilledLeakageItem {
                category: ev.category.clone(),
                description: ev.description.clone(),
                evidence: format!(
                    "Performed {} (qty {}) not matched on current admission invoice lines",
                    ev.category,
                    ev.quantity.max(1)
                ),
                suggested_action: format!(
                    "Verify package inclusion or add {} charge before final bill generation",
                    ev.category
                ),
                confidence: if billed_lower.is_empty() {
                    "medium"
                } else {
                    "high"
                }
                .to_owned(),
            });
        }
    }

    let summary = if flagged.is_empty() {
        format!(
            "Checked {} clinical events against {} billed lines — no obvious unbilled items found.",
            performed.len(),
            billed_items.len()
        )
    } else {
        format!(
            "Flagged {} potentially unbilled item(s) out of {} performed clinical events for \
             pre-discharge billing review.",
            flagged.len(),
            performed.len()
        )
    };

    IpdLeakageAuditReport {
        admission_id,
        flagged_items: flagged,
        summary,
        total_checked_events: performed.len(),
        used_fallback: true,
    }
}

/// Normalizes a clinical/billing label into lowercase alphanumeric words for matching.
fn normalize_token(input: &str) -> String {
    input
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Returns true if a performed event's significant tokens appear in any billed invoice line.
fn event_matches_billed(event_desc: &str, billed_normalized: &[String]) -> bool {
    let norm = normalize_token(event_desc);
    if norm.is_empty() {
        return true;
    }
    let words: Vec<&str> = norm.split_whitespace().filter(|w| w.len() >= 4).collect();
    billed_normalized.iter().any(|b| {
        b.contains(&norm)
            || norm.contains(b.as_str())
            || (!words.is_empty() && words.iter().all(|w| b.contains(w)))
    })
}
