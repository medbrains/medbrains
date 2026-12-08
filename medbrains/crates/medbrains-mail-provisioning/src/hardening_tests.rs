#![cfg(test)]
//! Unit tests for Stalwart mail fail-closed production guards, domain checks, and strict DNS policy.

use crate::DnsRecord;
use crate::hardening::{
    augment_hardened_dns_records, resolve_stalwart_config, validate_mail_domain,
    validate_mailbox_input,
};

#[test]
fn fails_closed_on_missing_secret_dev_secret_or_insecure_tls_in_prod() {
    assert!(resolve_stalwart_config(Some("production"), None, None, None, false).is_err());
    assert!(
        resolve_stalwart_config(
            Some("production"),
            None,
            None,
            Some("medbrains_dev".into()),
            false,
        )
        .is_err()
    );
    assert!(
        resolve_stalwart_config(
            Some("production"),
            None,
            None,
            Some("StrongProdSecret#99".into()),
            true,
        )
        .is_err()
    );
    assert!(
        resolve_stalwart_config(
            Some("production"),
            Some("https://127.0.0.1:8086/".into()),
            None,
            Some("StrongProdSecret#99".into()),
            false,
        )
        .is_ok()
    );
    assert!(resolve_stalwart_config(Some("dev"), None, None, None, true).is_ok());
}

#[test]
fn rejects_ssrf_traversal_and_weak_mailbox_passwords() {
    assert!(validate_mail_domain("hospital.org").is_ok());
    assert!(validate_mail_domain("../etc/passwd").is_err());
    assert!(validate_mail_domain("*.hospital.org").is_err());
    assert!(validate_mail_domain("127.0.0.1").is_err());
    assert!(validate_mail_domain("localhost").is_err());

    assert!(validate_mailbox_input("noreply@hospital.org", "short123").is_err());
    assert!(validate_mailbox_input("noreply@hospital.org", "NoreplyStrong!2026").is_err());
    assert_eq!(
        validate_mailbox_input("  NoReply@Hospital.ORG ", "HospMail#2026!Secure")
            .ok()
            .as_deref(),
        Some("noreply@hospital.org")
    );
}

#[test]
fn upgrades_weak_dmarc_to_strict_reject_and_appends_mta_sts_and_tls_rpt() {
    let initial = vec![DnsRecord {
        record_type: "TXT".into(),
        host: "_dmarc.care.org".into(),
        value: "v=DMARC1; p=none".into(),
    }];
    let out = augment_hardened_dns_records("care.org", initial);
    assert!(out.iter().any(|r| {
        r.host == "_dmarc.care.org"
            && r.value.contains("p=reject")
            && r.value.contains("sp=reject")
            && r.value.contains("adkim=s")
            && r.value.contains("aspf=s")
    }));
    assert!(
        out.iter()
            .any(|r| r.host == "care.org" && r.value == "v=spf1 mx -all")
    );
    assert!(
        out.iter()
            .any(|r| r.host == "_mta-sts.care.org" && r.value.starts_with("v=STSv1"))
    );
    assert!(
        out.iter()
            .any(|r| r.host == "_smtp._tls.care.org" && r.value.starts_with("v=TLSRPTv1"))
    );
}
