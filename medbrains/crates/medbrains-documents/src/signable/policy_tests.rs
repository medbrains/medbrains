#![cfg(test)]

use medbrains_server_core::error::AppError;
use uuid::Uuid;

use super::{
    SigningPolicy, check_active_signatures as check, require_role_allowed as allow, signing_policy,
    try_signing_policy,
};
use crate::signable::{SIGNABLE, find};

#[test]
fn signing_policy_covers_all_types_and_blocks_disallowed_roles() {
    for t in SIGNABLE {
        let p = try_signing_policy(t.record_type);
        assert!(p.is_some(), "{} missing policy", t.record_type);
        if let Some(p) = p {
            assert!(p.max_co_signers >= 1 && p.allow_witness == (p.max_witnesses > 0));
        }
    }
    assert_eq!(signing_policy("unknown"), SigningPolicy::NONE);
    let is_403 = |r: Result<(), AppError>| matches!(r, Err(AppError::ForbiddenReason(_)));
    for k in [
        "prescription",
        "lab_report",
        "radiology_report",
        "medical_certificate",
    ] {
        let p = signing_policy(k);
        assert_eq!(
            (p.max_co_signers, p.max_attestors, p.allow_witness),
            (1, 0, false)
        );
        if let Ok(s) = find(k) {
            assert!(
                allow(s, "co_signer").is_ok()
                    && is_403(allow(s, "witness"))
                    && is_403(allow(s, "attestor"))
            );
        }
    }
    if let Ok(mlc) = find("mlc_report") {
        assert!(signing_policy("mlc_report").max_co_signers == 2 && allow(mlc, "witness").is_ok());
    }
}

#[test]
fn active_signatures_block_duplicates_and_enforce_caps() {
    let (rx_r, mlc_r) = (find("prescription"), find("mlc_report"));
    assert!(rx_r.is_ok() && mlc_r.is_ok());
    let (Ok(rx), Ok(mlc)) = (rx_r, mlc_r) else {
        return;
    };
    let (u1, u2, u3, u4) = (
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
    );
    let is_409 = |r: Result<(), AppError>| matches!(r, Err(AppError::Conflict(_)));
    let p1 = vec![(u1, "primary".to_owned())];
    assert!(is_409(check(rx, "co_signer", u1, &p1)) && check(rx, "co_signer", u2, &p1).is_ok());
    let p2 = vec![(u1, "primary".to_owned()), (u2, "co_signer".to_owned())];
    assert!(is_409(check(rx, "co_signer", u2, &p2)) && is_409(check(rx, "co_signer", u3, &p2)));
    assert!(check(mlc, "co_signer", u3, &p2).is_ok());
    let p3 = vec![p2[0].clone(), p2[1].clone(), (u3, "co_signer".to_owned())];
    assert!(is_409(check(mlc, "co_signer", u4, &p3)));
}
