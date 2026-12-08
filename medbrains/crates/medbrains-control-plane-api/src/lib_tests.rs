//! Unit tests for Control Plane HTTP bundle handlers (CP-1d).
#![cfg(test)]

use std::collections::BTreeMap;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use medbrains_control_plane::{
    intake::{DeploymentSubstrate, IntakeProfile, PackageEdition, RegulatoryFlags},
    lease::{
        BrickEntitlement, BrickState, LEASE_FORMAT_VERSION, LeasePayload, LeaseStatus,
        LeaseWatermark, sign_lease,
    },
    sop::StepStatus,
};
use medbrains_core::signature::{Ed25519Signer, MlDsa65Signer, Signer};

use crate::{
    LeaseVerifyRequest, SopTransitionRequest, apply_sop_transition, evaluate_intake_bundle,
    verify_lease_bundle,
};

/// Evaluates an intake profile and transitions its first actionable SOP step end-to-end.
#[test]
fn intake_bundle_and_sop_transition_flow() -> Result<(), Box<dyn std::error::Error>> {
    let profile = IntakeProfile {
        facility_name: "Riverview Hospital".to_owned(),
        country_code: "IN".to_owned(),
        campuses: 1,
        total_beds: 80,
        icu_beds: 10,
        ot_rooms: 2,
        clinical_seats: 120,
        substrate: DeploymentSubstrate::BareMetal,
        regulatory: RegulatoryFlags::default(),
        has_inhouse_lab: true,
        has_inhouse_pharmacy: true,
        has_radiology_pacs: false,
        has_lis_analyzers: false,
        needs_legacy_migration: false,
        handheld_scanners: 4,
        extra_bricks: Vec::new(),
    };
    let eval = evaluate_intake_bundle(&profile)?;
    assert_eq!(eval.readiness.next_actionable_ids, vec!["infra.provision"]);
    let updated = apply_sop_transition(SopTransitionRequest {
        checklist: eval.checklist,
        step_id: "infra.provision".to_owned(),
        new_status: StepStatus::Verified {
            by: "ops@hospital".to_owned(),
            evidence: "luks2-tpm2-ok".to_owned(),
        },
    })?;
    assert_eq!(updated.readiness.completed_steps, 1);
    assert_eq!(
        updated.readiness.next_actionable_ids,
        vec!["iam.kanidm_it_gate"]
    );
    Ok(())
}

/// Lease verify bundle validates real hybrid Ed25519 + ML-DSA-65 signatures and rejects bad base64.
#[test]
fn lease_verify_bundle_checks_hybrid_pq_and_bad_keys() -> Result<(), Box<dyn std::error::Error>> {
    let ed_seed: [u8; 32] = core::array::from_fn(|i| u8::try_from(i + 3).unwrap_or(3));
    let pq_seed: [u8; 32] = core::array::from_fn(|i| u8::try_from(240 - i).unwrap_or(4));
    let ed = Ed25519Signer::from_seed(&ed_seed)?;
    let pq = MlDsa65Signer::from_seed(&pq_seed)?;
    let payload = LeasePayload {
        format: LEASE_FORMAT_VERSION,
        lease_id: "lse_api_test".to_owned(),
        lease_seq: 5,
        org_id: "org_1".to_owned(),
        hospital_id: "hosp_1".to_owned(),
        deployment_id: "dep_1".to_owned(),
        machine_fingerprint_sha384: "abc123".to_owned(),
        substrate: DeploymentSubstrate::BareMetal,
        edition: PackageEdition::MultiSpecialtyGrowth,
        issued_at_unix: 1_796_000_000,
        valid_until_unix: 1_798_592_000,
        grace_days: 14,
        revocation_epoch: 1,
        bricks: BTreeMap::from([(
            "opd".to_owned(),
            BrickEntitlement {
                state: BrickState::Enabled,
                seat_limit: None,
                bed_limit: None,
            },
        )]),
        max_beds: 100,
        max_seats: 200,
        soft_grace_pct: 15,
        entitles: vec!["updates".to_owned()],
    };
    let signed = sign_lease(payload, &ed, &pq, 1)?;
    let req = LeaseVerifyRequest {
        signed_lease: signed,
        key_ver: 1,
        ed25519_pub_b64: B64.encode(ed.public_key()),
        ml_dsa_65_pub_b64: B64.encode(pq.public_key()),
        watermark: LeaseWatermark::default(),
    };
    let res = verify_lease_bundle(&req, 1_797_000_000)?;
    assert_eq!(res.status, LeaseStatus::Active);
    assert_eq!(res.brick_count, 1);
    assert_eq!(res.verified_at_unix, 1_797_000_000);
    assert!(res.diagnostic_only);

    let mut bad = req;
    bad.ed25519_pub_b64 = "!!!not-base64!!!".to_owned();
    assert!(verify_lease_bundle(&bad, 1_797_000_000).is_err());
    Ok(())
}
