//! Security validation, production fail-closed config, and hardened DNS policy for Stalwart (CP-2c.1).
#![allow(clippy::redundant_pub_crate)]

use medbrains_core::secrets::sealing::{environment_name, is_dev_like};
use medbrains_server_core::error::AppError;
use medbrains_server_core::validation::{ValidationErrors, validate_password};

use crate::DnsRecord;

const DEV_DEFAULT_SECRET: &str = "medbrains_dev";
const MAX_DOMAIN_LEN: usize = 253;
const MAX_LABEL_LEN: usize = 63;

/// Returns true when `env_name` resolves to a dev/test/ci runtime under repo-wide sealing rules.
#[must_use]
pub(super) fn is_dev_runtime(env_name: Option<&str>) -> bool {
    is_dev_like(&environment_name(env_name))
}

/// Validates Stalwart client env settings, failing closed on missing secrets or insecure TLS in prod.
pub(super) fn resolve_stalwart_config(
    env_name: Option<&str>,
    api_url: Option<String>,
    admin_user: Option<String>,
    admin_secret: Option<String>,
    insecure_tls: bool,
) -> Result<(String, String, String, bool), AppError> {
    let dev = is_dev_runtime(env_name);
    if insecure_tls && !dev {
        return Err(AppError::ServiceUnavailable(
            "STALWART_INSECURE_TLS is forbidden outside dev/test environments".to_owned(),
        ));
    }
    let secret = match admin_secret
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
    {
        Some(s) if !dev && s == DEV_DEFAULT_SECRET => {
            return Err(AppError::ServiceUnavailable(
                "STALWART_ADMIN_SECRET must not use the dev default in production".to_owned(),
            ));
        }
        Some(s) => s,
        None if dev => DEV_DEFAULT_SECRET.to_owned(),
        None => {
            return Err(AppError::ServiceUnavailable(
                "STALWART_ADMIN_SECRET must be set to provision Stalwart mail".to_owned(),
            ));
        }
    };
    let url = api_url
        .map(|s| s.trim().trim_end_matches('/').to_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "https://localhost:8086".to_owned());
    let user = admin_user
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "admin".to_owned());
    Ok((url, user, secret, insecure_tls))
}

/// Validates and normalizes an RFC-1035 mail domain, rejecting path traversal, wildcards, and IPs.
pub(super) fn validate_mail_domain(raw: &str) -> Result<String, AppError> {
    let domain = raw.trim().to_ascii_lowercase();
    if domain.is_empty()
        || domain.len() > MAX_DOMAIN_LEN
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
    {
        return Err(AppError::BadRequest("Enter a valid mail domain".to_owned()));
    }
    let labels: Vec<&str> = domain.split('.').collect();
    let all_numeric = labels
        .iter()
        .all(|l| !l.is_empty() && l.bytes().all(|b| b.is_ascii_digit()));
    if all_numeric {
        return Err(AppError::BadRequest(
            "Mail domain cannot be an IP address".to_owned(),
        ));
    }
    for label in &labels {
        if label.is_empty()
            || label.len() > MAX_LABEL_LEN
            || label.starts_with('-')
            || label.ends_with('-')
            || !label
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        {
            return Err(AppError::BadRequest(
                "Mail domain contains invalid characters".to_owned(),
            ));
        }
    }
    Ok(domain)
}

/// Validates a mailbox email address and enforces the 12-char hospital password policy.
pub(super) fn validate_mailbox_input(raw_email: &str, password: &str) -> Result<String, AppError> {
    let email = raw_email.trim().to_ascii_lowercase();
    let Some((local, domain)) = email.split_once('@') else {
        return Err(AppError::BadRequest(
            "Enter a valid email address".to_owned(),
        ));
    };
    if local.is_empty()
        || local.len() > 64
        || domain.contains('@')
        || !local.bytes().all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-' | b'+')
        })
    {
        return Err(AppError::BadRequest(
            "Enter a valid email address".to_owned(),
        ));
    }
    let clean_domain = validate_mail_domain(domain)?;
    let mut problems = ValidationErrors::new();
    validate_password(&mut problems, "password", (password, local));
    if problems.has_errors() {
        return Err(AppError::BadRequest(
            "Mailbox password must be 12..=128 chars with upper, lower, digit, special, and no username"
                .to_owned(),
        ));
    }
    Ok(format!("{local}@{clean_domain}"))
}

/// Normalizes an existing SPF record to end with `-all` (hard fail), preserving `redirect=` policies.
fn harden_spf_value(raw: &str) -> String {
    let base = raw.trim_end();
    if base
        .split_whitespace()
        .any(|tok| tok.to_ascii_lowercase().starts_with("redirect="))
    {
        return base.to_owned();
    }
    let stem = base
        .rsplit_once(' ')
        .filter(|(_, last)| matches!(*last, "~all" | "+all" | "?all" | "-all"))
        .map_or(base, |(head, _)| head);
    format!("{stem} -all")
}

/// Augments Stalwart DNS records with strict `p=reject` DMARC, `-all` SPF, MTA-STS, and TLS-RPT.
pub(super) fn augment_hardened_dns_records(
    domain: &str,
    mut records: Vec<DnsRecord>,
) -> Vec<DnsRecord> {
    let dmarc_host = format!("_dmarc.{domain}");
    let strict_dmarc =
        format!("v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s; rua=mailto:dmarc@{domain}");
    records.retain(|r| {
        !(r.record_type.eq_ignore_ascii_case("TXT") && r.host.eq_ignore_ascii_case(&dmarc_host))
    });
    records.push(DnsRecord {
        record_type: "TXT".to_owned(),
        host: dmarc_host,
        value: strict_dmarc,
    });
    let mut spf_found = false;
    for r in &mut records {
        if r.record_type.eq_ignore_ascii_case("TXT")
            && r.value.to_ascii_lowercase().starts_with("v=spf1")
        {
            spf_found = true;
            r.value = harden_spf_value(&r.value);
        }
    }
    if !spf_found {
        records.push(DnsRecord {
            record_type: "TXT".to_owned(),
            host: domain.to_owned(),
            value: "v=spf1 mx -all".to_owned(),
        });
    }
    let mta_sts_host = format!("_mta-sts.{domain}");
    if !records
        .iter()
        .any(|r| r.host.eq_ignore_ascii_case(&mta_sts_host))
    {
        records.push(DnsRecord {
            record_type: "TXT".to_owned(),
            host: mta_sts_host,
            value: "v=STSv1; id=20261208".to_owned(),
        });
    }
    let tls_rpt_host = format!("_smtp._tls.{domain}");
    if !records
        .iter()
        .any(|r| r.host.eq_ignore_ascii_case(&tls_rpt_host))
    {
        records.push(DnsRecord {
            record_type: "TXT".to_owned(),
            host: tls_rpt_host,
            value: format!("v=TLSRPTv1; rua=mailto:tlsrpt@{domain}"),
        });
    }
    records
}
