#![cfg(test)]
//! Unit tests for Stalwart mail fail-closed production guards, domain checks, and strict DNS policy.

use crate::DnsRecord;
use crate::hardening::{
    augment_hardened_dns_records, resolve_stalwart_config, validate_mail_domain,
    validate_mailbox_input,
};

/// Builds a TXT `DnsRecord` fixture for DNS hardening assertions.
fn txt(host: &str, value: &str) -> DnsRecord {
    DnsRecord {
        record_type: "TXT".into(),
        host: host.into(),
        value: value.into(),
    }
}

#[test]
fn fails_closed_on_missing_secret_dev_secret_or_insecure_tls_in_prod() {
    let prod = Some("production");
    let strong = Some("StrongProdSecret#99".into());
    assert!(resolve_stalwart_config(prod, None, None, None, false).is_err());
    assert!(
        resolve_stalwart_config(prod, None, None, Some("medbrains_dev".into()), false).is_err()
    );
    assert!(resolve_stalwart_config(prod, None, None, strong.clone(), true).is_err());
    assert!(
        resolve_stalwart_config(
            prod,
            Some("https://127.0.0.1:8086/".into()),
            None,
            strong,
            false
        )
        .is_ok()
    );
    assert!(resolve_stalwart_config(Some("dev"), None, None, None, true).is_ok());
    assert!(resolve_stalwart_config(Some("ci"), None, None, None, true).is_ok());
}

#[test]
fn rejects_invalid_mail_domains_and_weak_mailbox_passwords() {
    for bad in ["../etc/passwd", "*.hospital.org", "127.0.0.1", "localhost"] {
        assert!(validate_mail_domain(bad).is_err(), "expected err for {bad}");
    }
    assert!(validate_mail_domain("hospital.org").is_ok());
    assert!(validate_mailbox_input("noreply@hospital.org", "short123").is_err());
    assert!(validate_mailbox_input("noreply@hospital.org", "Ab1!short11").is_err());
    assert!(validate_mailbox_input("noreply@hospital.org", "Ab1!valid12x").is_ok());
    assert!(validate_mailbox_input("noreply@hospital.org", "NoreplyStrong!2026").is_err());
    let ok = validate_mailbox_input("  NoReply@Hospital.ORG ", "HospMail#2026!Secure").ok();
    assert_eq!(ok.as_deref(), Some("noreply@hospital.org"));
}

#[test]
fn upgrades_weak_dmarc_and_spf_deduplicates_dmarc_and_appends_mta_sts_and_tls_rpt() {
    let initial = vec![
        txt("_dmarc.care.org", "v=DMARC1; p=none"),
        txt("_dmarc.care.org", "v=DMARC1; p=quarantine"),
        txt("care.org", "v=spf1 mx include:relay.care.org ~all"),
    ];
    let out = augment_hardened_dns_records("care.org", initial);
    let dmarc: Vec<&DnsRecord> = out.iter().filter(|r| r.host == "_dmarc.care.org").collect();
    assert_eq!(dmarc.len(), 1);
    assert!(dmarc[0].value.contains("p=reject") && dmarc[0].value.contains("sp=reject"));
    assert!(dmarc[0].value.contains("adkim=s") && dmarc[0].value.contains("aspf=s"));
    assert!(
        out.iter()
            .any(|r| r.host == "care.org" && r.value == "v=spf1 mx include:relay.care.org -all")
    );
    assert!(
        out.iter()
            .any(|r| r.host == "_mta-sts.care.org" && r.value.starts_with("v=STSv1"))
    );
    assert!(
        out.iter()
            .any(|r| r.host == "_smtp._tls.care.org" && r.value.starts_with("v=TLSRPTv1"))
    );
    let fresh = augment_hardened_dns_records("care.org", Vec::new());
    assert!(
        fresh
            .iter()
            .any(|r| r.host == "care.org" && r.value == "v=spf1 mx -all")
    );
    let delegated = augment_hardened_dns_records(
        "care.org",
        vec![txt("care.org", "v=spf1 redirect=_spf.provider.net")],
    );
    assert!(
        delegated
            .iter()
            .any(|r| r.host == "care.org" && r.value == "v=spf1 redirect=_spf.provider.net")
    );
}
