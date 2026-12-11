//! Connector exchange audit record, field-allowlist stripper, and fail-closed
//! outbound consent gate (MB-131).
use super::ConnectorOutcome;
use crate::assurance::level_enum;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use uuid::Uuid;
const MAX_ALLOWLIST_DEPTH: usize = 32;
level_enum! { "Tri-state consent verdict passed to [`evaluate_exchange_gate`].", ConsentDecision { Allow, Deny, Unknown } }
level_enum! { "Reason an outbound exchange was rejected or held.", ExchangeGateReason { ConsentDenied, ConsentRevokedMidQueue, ConsentUnknown } }
/// Fail-closed verdict returned before signing or dispatching an exchange payload.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExchangeGateVerdict {
    Allow,
    Reject(ExchangeGateReason),
    HoldUnknown(ExchangeGateReason),
}
/// Fail-closed outbound gate: rejects mid-queue revocation, holds `Unknown`, enforces `requires_consent`.
pub const fn evaluate_exchange_gate(
    consent: ConsentDecision,
    revoked_mid_queue: bool,
    requires_consent: bool,
) -> ExchangeGateVerdict {
    use {ConsentDecision as C, ExchangeGateReason as R, ExchangeGateVerdict as V};
    if revoked_mid_queue {
        return V::Reject(R::ConsentRevokedMidQueue);
    }
    match (consent, requires_consent) {
        (C::Unknown, _) => V::HoldUnknown(R::ConsentUnknown),
        (C::Deny, true) => V::Reject(R::ConsentDenied),
        (C::Allow, _) | (C::Deny, false) => V::Allow,
    }
}
/// Immutable audit record emitted for every outbound partner exchange attempt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExchangeAuditRecord {
    pub actor: Uuid,
    pub subject_id: Uuid,
    pub purpose: String,
    pub consent_id: Option<Uuid>,
    pub legal_basis: String,
    pub partner_id: String,
    pub connector_id: String,
    pub version: String,
    pub payload_sha256: String,
    pub outcome: ConnectorOutcome,
    pub latency_ms: u64,
}
/// Computes the lowercase hex SHA-256 digest of a stripped JSON payload.
pub fn payload_sha256_hex(value: &Value) -> String {
    hex::encode(Sha256::digest(value.to_string().as_bytes()))
}
#[derive(Default)]
struct AllowNode {
    all: bool,
    kids: BTreeMap<String, Self>,
}
/// Filters `val` recursively against `node`, stripping every undeclared field.
fn filter(val: &Value, node: &AllowNode, depth: usize) -> Option<Value> {
    if node.all {
        return Some(val.clone());
    }
    if depth >= MAX_ALLOWLIST_DEPTH || node.kids.is_empty() {
        return None;
    }
    match val {
        Value::Object(map) => {
            let mut out = Map::new();
            for (k, v) in map {
                if let Some(kept) = node.kids.get(k).and_then(|c| filter(v, c, depth + 1)) {
                    out.insert(k.clone(), kept);
                }
            }
            (!out.is_empty()).then_some(Value::Object(out))
        }
        Value::Array(xs) => {
            let out: Vec<_> = xs
                .iter()
                .filter_map(|v| filter(v, node, depth + 1))
                .collect();
            (!out.is_empty()).then_some(Value::Array(out))
        }
        _ => None,
    }
}
/// Strips `value` to only the top-level and dot-nested keys in `allowed_fields`.
pub fn strip_to_allowlist(value: &Value, allowed_fields: &[&str]) -> Value {
    let mut root = AllowNode::default();
    for path in allowed_fields {
        let segs: Vec<&str> = path.split('.').filter(|s| !s.is_empty()).collect();
        if !segs.is_empty() && segs.len() <= MAX_ALLOWLIST_DEPTH {
            let mut node = &mut root;
            for seg in segs {
                node = node.kids.entry(seg.to_owned()).or_default();
            }
            node.all = true;
        }
    }
    let fallback = value.as_object().map_or(Value::Null, |_| Map::new().into());
    filter(value, &root, 0).unwrap_or(fallback)
}
#[cfg(test)]
mod tests {
    use serde_json::json;
    use uuid::Uuid;

    use super::{
        ConnectorOutcome, ConsentDecision as C, ExchangeAuditRecord, ExchangeGateReason as R,
        ExchangeGateVerdict as V, evaluate_exchange_gate as gate, payload_sha256_hex,
        strip_to_allowlist,
    };

    #[test]
    fn strip_gate_and_audit_record_invariants() {
        let p = json!({
            "uhid": "MB-001", "secret": "drop",
            "patient": { "name": "Asha", "psych_note": "private" },
            "items": [{ "code": "L1", "cost": 500 }, { "code": "L2", "flag": true }]
        });
        let kept = strip_to_allowlist(&p, &["uhid", "patient.name", "items.code"]);
        let want = json!({"uhid":"MB-001","patient":{"name":"Asha"},"items":[{"code":"L1"},{"code":"L2"}]});
        assert_eq!(kept, want);
        assert_eq!(strip_to_allowlist(&p, &[]), json!({}));
        let hold = V::HoldUnknown(R::ConsentUnknown);
        let rev = V::Reject(R::ConsentRevokedMidQueue);
        assert!(gate(C::Allow, false, true) == V::Allow && gate(C::Deny, false, false) == V::Allow);
        assert_eq!(gate(C::Deny, false, true), V::Reject(R::ConsentDenied));
        assert!(gate(C::Unknown, false, true) == hold && gate(C::Unknown, false, false) == hold);
        assert_eq!(gate(C::Allow, true, false), rev);
        let (id, sha) = (Uuid::new_v4(), payload_sha256_hex(&kept));
        let rec = ExchangeAuditRecord {
            actor: id,
            subject_id: id,
            purpose: "claim".into(),
            consent_id: Some(id),
            legal_basis: "consent".into(),
            partner_id: "nhcx".into(),
            connector_id: "nhcx".into(),
            version: "1.0.0".into(),
            payload_sha256: sha,
            outcome: ConnectorOutcome::Delivered("ok".into()),
            latency_ms: 42,
        };
        assert_eq!(rec.payload_sha256.len(), 64);
    }
}
