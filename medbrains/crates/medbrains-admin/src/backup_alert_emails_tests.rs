#![cfg(test)]
//! Unit tests for backup safety alert recipient email validation and outbox payload formatting.

use super::backup_alert_emails::{
    MAX_ALERT_EMAILS, build_backup_alert_payload, is_valid_email, validate_alert_emails,
};

/// Verifies email syntax validation accepts normal addresses and rejects malformed inputs.
#[test]
fn validates_email_syntax_strictly() {
    assert!(is_valid_email("owner@rishihospital.in"));
    assert!(is_valid_email("it.admin+backup@medbrains.in"));
    assert!(!is_valid_email("not-an-email"));
    assert!(!is_valid_email("a@b"));
    assert!(!is_valid_email("bad space@medbrains.in"));
    assert!(!is_valid_email("@medbrains.in"));
    assert!(!is_valid_email("admin@.in"));
}

/// Verifies recipient lists normalize case, deduplicate, skip blanks, and enforce max cap.
#[test]
fn normalizes_deduplicates_and_caps_alert_recipients() {
    let input = vec![
        " Owner@Rishi.in ".to_owned(),
        "".to_owned(),
        "owner@rishi.in".to_owned(),
        "it@rishi.in".to_owned(),
    ];
    let ok = validate_alert_emails(&input);
    assert!(ok.is_ok());
    if let Ok(emails) = ok {
        assert_eq!(emails, vec!["owner@rishi.in", "it@rishi.in"]);
    }
    assert!(validate_alert_emails(&["bad-address".to_owned()]).is_err());

    let too_many: Vec<String> = (0..=MAX_ALERT_EMAILS)
        .map(|i| format!("staff{i}@rishi.in"))
        .collect();
    assert!(validate_alert_emails(&too_many).is_err());
}

/// Verifies backup alert email payload carries recipient, subject, MB size, and log path.
#[test]
fn formats_backup_alert_outbox_payload() {
    let payload = build_backup_alert_payload(
        "owner@rishi.in",
        "standalone-20261222-185500.dump",
        7_340_032,
    );
    assert_eq!(payload["to"], "owner@rishi.in");
    assert!(
        payload["subject"]
            .as_str()
            .is_some_and(|s| s.contains("standalone-20261222-185500.dump"))
    );
    assert!(
        payload["text"]
            .as_str()
            .is_some_and(|s| s.contains("7.00 MB"))
    );
    assert!(
        payload["html"]
            .as_str()
            .is_some_and(|s| s.contains("Database backups"))
    );
}
