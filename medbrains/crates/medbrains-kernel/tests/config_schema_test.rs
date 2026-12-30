//! Regression tests for `MB-290` (JSONB `schema_version`, upcasters, additive merge)
//! and `MB-291` (immutable audit payloads with secret redaction & policy snapshots).

use medbrains_kernel::config_schema::{
    CURRENT_SCHEMA_VERSION, Upcaster, build_setting_audit_payload, policy_matches_snapshot,
    prepare_setting_write, read_schema_version, resolve_effective_policy, upcast_value,
};
use serde_json::{Map, Value, json};

/// Copy legacy `timeout` to `timeout_secs` on v0 -> v1 while preserving unknown keys.
fn v0_to_v1(m: &mut Map<String, Value>) {
    if !m.contains_key("timeout_secs")
        && let Some(old) = m.get("timeout").cloned()
    {
        m.insert("timeout_secs".to_owned(), old);
    }
}
/// Add default `retry` on v1 -> v2 when absent.
fn v1_to_v2(m: &mut Map<String, Value>) {
    m.entry("retry".to_owned()).or_insert_with(|| json!("exp"));
}
/// Legacy v0 blobs default to 0, upcast with additive defaults, and run multi-version chains.
#[test]
fn legacy_v0_upcasts_with_defaults_and_multi_version_chain() {
    let legacy = json!({"provider": "smtp", "n": {"tls": "starttls"}});
    let defs = json!({"provider": "sg", "port": 587, "n": {"tls": "none", "t": 30}});
    assert_eq!(read_schema_version(&legacy), 0);
    let up = upcast_value(&legacy, CURRENT_SCHEMA_VERSION, &[], Some(&defs));
    let again = upcast_value(&up, CURRENT_SCHEMA_VERSION, &[], Some(&defs));
    let exp = json!({"schema_version": 1, "provider": "smtp", "port": 587, "n": {"tls": "starttls", "t": 30}});
    assert_eq!(up, again);
    assert_eq!(up, exp);
    let chain: [Upcaster; 2] = [(0, v0_to_v1), (1, v1_to_v2)];
    let mv = upcast_value(&json!({"timeout": 15, "ext": "k"}), 2, &chain, None);
    let e2 =
        json!({"schema_version": 2, "timeout": 15, "timeout_secs": 15, "retry": "exp", "ext": "k"});
    assert_eq!(mv, e2);
}
/// Unknown future/custom keys survive read-modify-write, explicit `null` clears fields, scalars pass through.
#[test]
fn unknown_keys_monotonic_version_and_scalars_preserved() {
    let old = json!({"schema_version": 3, "future": true, "n": {"a": 1, "ext": "k", "drop": "x"}});
    let patch = json!({"schema_version": 1, "n": {"a": 2, "drop": null}});
    let merged = prepare_setting_write(Some(&old), &patch, CURRENT_SCHEMA_VERSION, &[]);
    let exp = json!({"schema_version": 3, "future": true, "n": {"a": 2, "ext": "k", "drop": null}});
    assert_eq!(merged, exp);
    let v0 = json!({"assistant_enabled": false, "api_key_secret": "main"});
    let next = prepare_setting_write(Some(&v0), &json!({"model": "m1"}), 1, &[]);
    let exp_ai = json!({"schema_version": 1, "assistant_enabled": false, "api_key_secret": "main", "model": "m1"});
    assert_eq!(next, exp_ai);
    let sc = prepare_setting_write(Some(&json!("a")), &json!("b"), 1, &[]);
    assert_eq!(sc, json!("b"));
}
/// Audit payloads track versions + changed keys, redact all credential variants, and pin snapshots.
#[test]
fn audit_payload_redacts_secrets_and_policy_snapshot_pins_rules() -> Result<(), &'static str> {
    let old = json!({"m": "v1", "api_key": "s1", "smtp_pass": "p1", "pwd": "w1", "aws_access_key_id": "a1", "private-key": "k1", "n": {"smtp_password": "x1", "h": "x"}});
    let new = json!({"schema_version": 1, "m": "v2", "api_key": "s2", "smtp_pass": "p2", "pwd": "w2", "aws_access_key_id": "a2", "private-key": "k2", "n": {"smtp_password": "x2", "h": "x"}});
    let (oe, ne) = build_setting_audit_payload("ai", "config", Some(&old), &new, Some("rot"));
    let oe = oe.ok_or("expected old_values")?;
    let exp_old = json!({"category": "ai", "key": "config", "schema_version": 0, "value": {"m": "v1", "api_key": "[REDACTED]", "smtp_pass": "[REDACTED]", "pwd": "[REDACTED]", "aws_access_key_id": "[REDACTED]", "private-key": "[REDACTED]", "n": {"smtp_password": "[REDACTED]", "h": "x"}}});
    let exp_new = json!({"category": "ai", "key": "config", "old_schema_version": 0, "schema_version": 1, "changed_keys": ["api_key", "aws_access_key_id", "m", "n.smtp_password", "private-key", "pwd", "smtp_pass"], "effective_from": "forward_only", "reason": "rot", "value": {"schema_version": 1, "m": "v2", "api_key": "[REDACTED]", "smtp_pass": "[REDACTED]", "pwd": "[REDACTED]", "aws_access_key_id": "[REDACTED]", "private-key": "[REDACTED]", "n": {"smtp_password": "[REDACTED]", "h": "x"}}});
    assert_eq!(oe, exp_old);
    assert_eq!(ne, exp_new);
    let (_, sec) = build_setting_audit_payload("wh", "signing_secret", None, &json!("raw"), None);
    assert_eq!(sec["value"], "[REDACTED]");
    assert_eq!(sec["changed_keys"], json!(["$value"]));
    let (_, ok) = build_setting_audit_payload("ops", "visitor_pass_hours", None, &json!(4), None);
    assert_eq!(ok["value"], 4);
    let v1 = json!({"tax_rate": 5});
    let v2 = json!({"schema_version": 1, "tax_rate": 12});
    let v1_up = json!({"schema_version": 1, "tax_rate": 5});
    assert!(policy_matches_snapshot(&v1, &v1_up) && !policy_matches_snapshot(&v1, &v2));
    assert_eq!(resolve_effective_policy(Some(&v1), &v2)["tax_rate"], 5);
    assert_eq!(resolve_effective_policy(None, &v2)["tax_rate"], 12);
    Ok(())
}
