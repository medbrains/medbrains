//! Unit tests for post-quantum hybrid `.mblease` signing and verification (CP-1c).
#![cfg(test)]

use std::collections::BTreeMap;

use medbrains_core::signature::{Ed25519Signer, MlDsa65Signer, Signer};

use crate::intake::{DeploymentSubstrate, PackageEdition};
use crate::lease::{
    BrickEntitlement, BrickState, LEASE_FORMAT_VERSION, LeaseError, LeasePayload, LeaseStatus,
    LeaseVerifyKey, LeaseWatermark, check_brick_access, sign_lease, verify_lease,
};

/// Builds a brick entitlement with no seat or bed sub-cap.
const fn brick(state: BrickState) -> BrickEntitlement {
    BrickEntitlement {
        state,
        seat_limit: None,
        bed_limit: None,
    }
}

/// Constructs a valid `.mblease` v2 payload fixture with enabled and archived bricks.
fn sample_payload() -> LeasePayload {
    LeasePayload {
        format: LEASE_FORMAT_VERSION,
        lease_id: "lse_019b8c7d".to_owned(),
        lease_seq: 42,
        org_id: "org_demo".to_owned(),
        hospital_id: "hosp_demo".to_owned(),
        deployment_id: "dep_demo".to_owned(),
        machine_fingerprint_sha384: "9f86d081884c7d659a2feaa0c55ad015".to_owned(),
        substrate: DeploymentSubstrate::BareMetal,
        edition: PackageEdition::MultiSpecialtyGrowth,
        issued_at_unix: 1_796_000_000,
        valid_until_unix: 1_798_592_000,
        grace_days: 14,
        revocation_epoch: 17,
        bricks: BTreeMap::from([
            ("opd".to_owned(), brick(BrickState::Enabled)),
            ("cath_lab".to_owned(), brick(BrickState::ReadOnlyArchive)),
        ]),
        max_beds: 150,
        max_seats: 250,
        soft_grace_pct: 15,
        entitles: vec!["updates".to_owned(), "pitr_backup".to_owned()],
    }
}

/// Builds deterministic non-constant test signers and matching verify key.
fn test_keys() -> Result<(Ed25519Signer, MlDsa65Signer, LeaseVerifyKey), Box<dyn std::error::Error>>
{
    let ed_seed: [u8; 32] = core::array::from_fn(|i| u8::try_from(i + 1).unwrap_or(1));
    let pq_seed: [u8; 32] = core::array::from_fn(|i| u8::try_from(250 - i).unwrap_or(2));
    let ed = Ed25519Signer::from_seed(&ed_seed)?;
    let pq = MlDsa65Signer::from_seed(&pq_seed)?;
    let vk = LeaseVerifyKey {
        key_ver: 12,
        ed25519_pub: ed.public_key().to_vec(),
        ml_dsa_65_pub: pq.public_key().to_vec(),
    };
    Ok((ed, pq, vk))
}

/// Hybrid Ed25519 + ML-DSA-65 lease signs, verifies, enforces grace/expiry, and blocks tampering.
#[test]
fn hybrid_pq_lease_signs_verifies_and_rejects_tampering() -> Result<(), Box<dyn std::error::Error>>
{
    let (ed, pq, vk) = test_keys()?;
    let signed = sign_lease(sample_payload(), &ed, &pq, 12)?;
    let wm = LeaseWatermark {
        min_lease_seq: 42,
        min_revocation_epoch: 17,
        max_observed_unix: 1_796_000_100,
    };

    assert_eq!(
        verify_lease(&signed, &vk, &wm, 1_797_000_000)?,
        LeaseStatus::Active
    );
    assert!(matches!(
        verify_lease(&signed, &vk, &wm, 1_799_000_000)?,
        LeaseStatus::Grace { .. }
    ));
    assert_eq!(
        verify_lease(&signed, &vk, &wm, 1_805_000_000)?,
        LeaseStatus::Expired
    );

    let expired_wm = LeaseWatermark {
        max_observed_unix: 1_805_000_000,
        ..wm
    };
    assert_eq!(
        verify_lease(&signed, &vk, &expired_wm, 1_796_500_000)?,
        LeaseStatus::Expired
    );

    let wrong_ver = LeaseVerifyKey {
        key_ver: vk.key_ver + 1,
        ..vk.clone()
    };
    assert_eq!(
        verify_lease(&signed, &wrong_ver, &wm, 1_797_000_000),
        Err(LeaseError::InvalidPayload("key version mismatch"))
    );

    let mut tampered = signed.clone();
    tampered.payload.max_beds = 999;
    assert_eq!(
        verify_lease(&tampered, &vk, &wm, 1_797_000_000),
        Err(LeaseError::Ed25519Mismatch)
    );

    let mut bad_pq = signed;
    bad_pq.signatures.ml_dsa_65_b64 = "AAAA".to_owned();
    assert_eq!(
        verify_lease(&bad_pq, &vk, &wm, 1_797_000_000),
        Err(LeaseError::MlDsa65Mismatch)
    );
    Ok(())
}

/// Anti-rollback watermarks and statutory `ReadOnlyArchive` brick rules fail closed.
#[test]
fn enforces_rollback_watermarks_and_read_only_archive() -> Result<(), Box<dyn std::error::Error>> {
    let (ed, pq, vk) = test_keys()?;
    let signed = sign_lease(sample_payload(), &ed, &pq, 12)?;
    let seq_wm = LeaseWatermark {
        min_lease_seq: 43,
        min_revocation_epoch: 17,
        max_observed_unix: 0,
    };
    assert!(matches!(
        verify_lease(&signed, &vk, &seq_wm, 1_797_000_000),
        Err(LeaseError::SequenceRollback { .. })
    ));
    let rev_wm = LeaseWatermark {
        min_lease_seq: 42,
        min_revocation_epoch: 18,
        max_observed_unix: 0,
    };
    assert!(matches!(
        verify_lease(&signed, &vk, &rev_wm, 1_797_000_000),
        Err(LeaseError::RevocationRollback { .. })
    ));
    assert_eq!(check_brick_access(&signed.payload, "opd", true), Ok(()));
    assert_eq!(
        check_brick_access(&signed.payload, "cath_lab", false),
        Ok(())
    );
    assert_eq!(
        check_brick_access(&signed.payload, "cath_lab", true),
        Err(LeaseError::BrickArchived("cath_lab".to_owned()))
    );
    assert_eq!(
        check_brick_access(&signed.payload, "companion", false),
        Err(LeaseError::BrickDisabled("companion".to_owned()))
    );
    Ok(())
}
