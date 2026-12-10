#![cfg(test)]

//! Unit tests for AI Wave 2 clinical & revenue draft heuristics and PC-PNDT guardrails
//! (`MB-258`, `MB-259`, `MB-260`).

use uuid::Uuid;

use crate::wave2_heuristics::{audit_ipd_leakage_heuristic, build_preauth_scrub_heuristic};
use crate::wave2_pcpndt::{
    PCPNDT_DECLARATION, build_radiology_draft_heuristic, enforce_pcpndt_guardrail,
    is_obstetric_ultrasound,
};
use crate::wave2_types::{
    ClinicalChargeEvent, RadiologyDraftRequest, RadiologyDraftResponse, TpaPreauthScrubRequest,
};

/// `MB-258`: Flags missing ICD-10, room-rent cap proportionate deduction, and IRDAI 3-hour SLA.
#[test]
fn tpa_preauth_scrub_flags_icd_room_cap_and_irdai_sla() {
    let req = TpaPreauthScrubRequest {
        patient_id: None,
        diagnosis_summary: "Acute appendicitis requiring emergency laparoscopic appendectomy"
            .to_owned(),
        icd10_codes: vec![],
        proposed_procedure: "Laparoscopic appendectomy".to_owned(),
        room_category: Some("Deluxe Private".to_owned()),
        policy_room_rent_cap_per_day: Some(5000.0),
        selected_room_rate_per_day: Some(8500.0),
        attached_documents: vec!["Policy e-card".to_owned()],
        hours_since_admission_or_request: Some(3.4),
        clinical_notes: None,
    };

    let report = build_preauth_scrub_heuristic(&req);
    assert_eq!(report.risk_level, "high");
    assert!(
        report
            .room_rent_risk
            .as_deref()
            .is_some_and(|s| s.contains("proportionate deduction"))
    );
    assert!(
        report
            .irdai_sla_warning
            .as_deref()
            .is_some_and(|s| s.contains("IRDAI 3-hour"))
    );
    assert!(
        report
            .missing_checklist_items
            .iter()
            .any(|m| m.contains("ICD-10"))
    );
    assert!(!report.suggested_justification.is_empty());
}

/// `MB-258`: Complete pre-auth within room cap and SLA returns low risk and high readiness.
#[test]
fn tpa_preauth_scrub_passes_complete_packet() {
    let req = TpaPreauthScrubRequest {
        patient_id: None,
        diagnosis_summary: "Acute cholecystitis with gallstones and severe biliary colic"
            .to_owned(),
        icd10_codes: vec!["K80.00".to_owned()],
        proposed_procedure: "Laparoscopic cholecystectomy".to_owned(),
        room_category: Some("Twin Sharing".to_owned()),
        policy_room_rent_cap_per_day: Some(6000.0),
        selected_room_rate_per_day: Some(4500.0),
        attached_documents: vec![
            "Photo ID KYC".to_owned(),
            "Insurance policy card".to_owned(),
            "Doctor clinical notes".to_owned(),
            "USG investigation report".to_owned(),
        ],
        hours_since_admission_or_request: Some(0.5),
        clinical_notes: Some("Admitted via ER".to_owned()),
    };

    let report = build_preauth_scrub_heuristic(&req);
    assert_eq!(report.risk_level, "low");
    assert_eq!(report.readiness_score, 100);
    assert!(report.room_rent_risk.is_none());
    assert!(report.irdai_sla_warning.is_none());
    assert!(report.missing_checklist_items.is_empty());
}

/// `MB-259`: Catches unbilled OT, MAR, lab, and consumable items while skipping billed items.
#[test]
fn ipd_leakage_audit_flags_only_unbilled_clinical_events() {
    let admission_id = Uuid::new_v4();
    let performed = vec![
        ClinicalChargeEvent {
            category: "Procedure/OT".to_owned(),
            description: "Central Venous Line Insertion".to_owned(),
            quantity: 1,
            performed_at: None,
        },
        ClinicalChargeEvent {
            category: "MAR Medication".to_owned(),
            description: "Meropenem 1g IV".to_owned(),
            quantity: 6,
            performed_at: None,
        },
        ClinicalChargeEvent {
            category: "Lab".to_owned(),
            description: "Serum Procalcitonin".to_owned(),
            quantity: 1,
            performed_at: None,
        },
    ];
    let billed = vec![
        "Meropenem 1g IV injection x6".to_owned(),
        "ICU Bed Charges - Day 1".to_owned(),
    ];

    let report = audit_ipd_leakage_heuristic(admission_id, &performed, &billed);
    assert_eq!(report.total_checked_events, 3);
    assert_eq!(report.flagged_items.len(), 2);
    assert!(
        report
            .flagged_items
            .iter()
            .any(|i| i.description.contains("Central Venous"))
    );
    assert!(
        report
            .flagged_items
            .iter()
            .any(|i| i.description.contains("Procalcitonin"))
    );
    assert!(
        !report
            .flagged_items
            .iter()
            .any(|i| i.description.contains("Meropenem"))
    );
}

/// `MB-260`: Hard PC-PNDT guardrail strips fetal sex text and appends mandatory declaration.
#[test]
fn radiology_draft_enforces_pcpndt_guardrail_on_obstetric_usg() {
    let req = RadiologyDraftRequest {
        patient_id: None,
        modality: "USG".to_owned(),
        body_part: "Obstetric Pelvis".to_owned(),
        clinical_indication: Some("20 week anomaly scan".to_owned()),
        is_obstetric: false,
        findings_bullets: vec![
            "Single live intrauterine fetus, cardiac activity present".to_owned(),
            "Normal amniotic fluid index; male fetus noted".to_owned(),
        ],
    };

    assert!(is_obstetric_ultrasound(&req));
    let draft = build_radiology_draft_heuristic(&req);
    assert!(!draft.findings.to_lowercase().contains("male fetus"));
    assert!(draft.findings.contains("[REDACTED PER PC-PNDT ACT]"));
    assert!(draft.findings.contains(PCPNDT_DECLARATION));
    assert_eq!(
        draft.pcpndt_declaration.as_deref(),
        Some(PCPNDT_DECLARATION)
    );
    assert!(
        draft
            .pcpndt_redacted_terms
            .contains(&"male fetus".to_owned())
    );
}

/// `MB-260`: Direct guardrail enforcement strips fetal sex from LLM-generated impressions too.
#[test]
fn pcpndt_guardrail_scrubs_llm_impression_and_skips_non_obstetric_ct() {
    let mut llm_obs = RadiologyDraftResponse {
        findings: "Single live fetus in cephalic presentation.".to_owned(),
        impression: "Normal 24-week pregnancy, baby girl.".to_owned(),
        recommendations: "Routine ANC follow-up.".to_owned(),
        ..RadiologyDraftResponse::default()
    };
    enforce_pcpndt_guardrail(&mut llm_obs, true);
    assert!(!llm_obs.impression.to_lowercase().contains("baby girl"));
    assert!(llm_obs.impression.contains("[REDACTED PER PC-PNDT ACT]"));
    assert!(llm_obs.pcpndt_declaration.is_some());

    let non_obs = RadiologyDraftRequest {
        patient_id: None,
        modality: "CT".to_owned(),
        body_part: "Chest".to_owned(),
        clinical_indication: Some("Persistent cough".to_owned()),
        is_obstetric: false,
        findings_bullets: vec!["Clear bilateral lung fields".to_owned()],
    };
    let ct_draft = build_radiology_draft_heuristic(&non_obs);
    assert!(ct_draft.pcpndt_declaration.is_none());
    assert!(!ct_draft.findings.contains("PC-PNDT"));
}
