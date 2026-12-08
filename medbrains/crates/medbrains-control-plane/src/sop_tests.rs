//! Unit tests for Control Plane verifiable DAG go-live SOP checklists (CP-1b).
#![cfg(test)]

use crate::intake::{DeploymentSubstrate, IntakeProfile, RegulatoryFlags, evaluate_intake};
use crate::sop::{
    OwnerRole, SopChecklist, SopError, SopPhase, SopStep, StepStatus, VerificationMode,
    generate_setup_checklist,
};

/// Builds a hospital or clinic intake fixture for SOP checklist tests.
#[rustfmt::skip]
fn fixture(substrate: DeploymentSubstrate, full: bool) -> IntakeProfile {
    let n = u32::from(full);
    IntakeProfile {
        facility_name: if full { "Kaveri" } else { "Sunrise" }.to_owned(), country_code: "IN".to_owned(),
        campuses: 1, total_beds: n * 150, icu_beds: n * 20, ot_rooms: u16::from(full) * 4,
        clinical_seats: if full { 260 } else { 10 }, substrate,
        regulatory: RegulatoryFlags { dispenses_controlled_drugs: full, seeks_hospital_accreditation: full, has_24x7_emergency: full, ..RegulatoryFlags::default() },
        has_inhouse_lab: full, has_inhouse_pharmacy: full, has_radiology_pacs: full, has_lis_analyzers: full,
        needs_legacy_migration: false, handheld_scanners: u16::from(full) * 10, extra_bricks: Vec::new(),
    }
}

/// Air-gap hospital blueprint emits all conditional steps and starts with `infra.provision`.
#[test]
fn airgap_hospital_generates_full_checklist() -> Result<(), Box<dyn std::error::Error>> {
    let bp = evaluate_intake(&fixture(DeploymentSubstrate::SovereignAirGap, true))?;
    let cl = generate_setup_checklist(&bp)?;
    let ids: Vec<&str> = cl.steps.iter().map(|s| s.id.as_str()).collect();
    #[rustfmt::skip]
    let want = ["infra.provision", "infra.airgap_keys", "masters.wards_ot", "reg.statutory_registers", "int.clinical_devices", "cutover.go_live_signoff"];
    for id in want {
        assert!(ids.contains(&id), "missing {id}");
    }
    assert!(!cl.readiness().ready_for_go_live);
    assert_eq!(cl.readiness().next_actionable_ids, vec!["infra.provision"]);
    Ok(())
}

/// Completing steps in DAG order unlocks downstream steps and rejects invalid inputs.
#[test]
fn clinic_reaches_go_live_and_rejects_bad_inputs() -> Result<(), Box<dyn std::error::Error>> {
    let bp = evaluate_intake(&fixture(DeploymentSubstrate::CloudAws, false))?;
    let mut cl = generate_setup_checklist(&bp)?;
    let ok = |by: &str, ev: &str| StepStatus::Verified {
        by: by.to_owned(),
        evidence: ev.to_owned(),
    };
    let pre = SopError::PrerequisiteIncomplete("infra.provision".to_owned());
    assert_eq!(cl.transition("iam.kanidm_it_gate", ok("a", "ok")), Err(pre));
    assert_eq!(
        cl.transition("infra.provision", ok(" ", "ok")),
        Err(SopError::ActorRequired)
    );
    assert_eq!(
        cl.transition("infra.provision", ok("a", " ")),
        Err(SopError::ActorRequired)
    );
    let w = StepStatus::Waived {
        by: "a".to_owned(),
        reason: String::new(),
    };
    assert_eq!(
        cl.transition("infra.provision", w),
        Err(SopError::WaiverReasonRequired)
    );
    let unk = SopError::UnknownStep("nope".to_owned());
    assert_eq!(cl.transition("nope", StepStatus::InProgress), Err(unk));
    #[rustfmt::skip]
    let order = ["infra.provision", "iam.kanidm_it_gate", "masters.facility", "reg.statutory_registers", "cutover.go_live_signoff"];
    for id in order {
        cl.transition(id, ok("eng", "ticket-1"))?;
    }
    assert!(matches!(
        cl.transition("infra.provision", StepStatus::Pending),
        Err(SopError::DependentCompleted(_))
    ));
    assert!(cl.readiness().ready_for_go_live);
    assert_eq!(cl.readiness().next_actionable_ids, Vec::<String>::new());
    Ok(())
}

/// Cyclic, duplicate, and dangling prerequisite graphs are rejected by `validate_dag`.
#[test]
fn validate_dag_rejects_cycles_duplicates_and_dangling() {
    #[rustfmt::skip]
    let mk = |id: &str, deps: &[&str]| SopStep {
        id: id.to_owned(), phase: SopPhase::Infrastructure, title: id.to_owned(),
        owner: OwnerRole::PlatformEngineer, verification: VerificationMode::AutomatedCheck,
        depends_on: deps.iter().map(|d| (*d).to_owned()).collect(),
        blocking_for_go_live: true, status: StepStatus::Pending,
    };
    #[rustfmt::skip]
    let cases = [vec![mk("a", &["b"]), mk("b", &["a"])], vec![mk("a", &[]), mk("a", &[])], vec![mk("a", &["missing"])]];
    for steps in cases {
        let cl = SopChecklist {
            facility_name: "T".to_owned(),
            steps,
        };
        assert!(matches!(cl.validate_dag(), Err(SopError::InvalidGraph(_))));
    }
}
