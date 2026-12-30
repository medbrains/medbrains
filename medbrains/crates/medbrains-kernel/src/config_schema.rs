//! Versioned JSONB setting schemas, forward upcasters, additive deep merge,
//! secret-redacted audit envelopes, and policy snapshots (`MB-290`, `MB-291`).

use std::collections::BTreeSet;

use serde_json::{Map, Value, json};

/// Monotonic schema version key on object setting blobs.
pub const SCHEMA_VERSION_KEY: &str = "schema_version";
/// Current schema version stamped on object setting blobs.
pub const CURRENT_SCHEMA_VERSION: u32 = 1;
const MAX_DEPTH: usize = 32;
const MAX_UPCAST_STEPS: u32 = 64;
const REDACTED: &str = "[REDACTED]";
const SECRET_MARKERS: &str = "secret,password,passwd,passphrase,pwd,token,api_key,apikey,access_key,private_key,credential,auth_key,signing_key,encryption_key";
/// Deterministic pure forward upcaster step `(from_version, transform)`.
pub type Upcaster = (u32, fn(&mut Map<String, Value>));
/// Prefer a `pinned` transition snapshot when present; fall back to `live` for new records.
pub fn resolve_effective_policy<'a>(pinned: Option<&'a Value>, live: &'a Value) -> &'a Value {
    pinned.unwrap_or(live)
}
/// True when `live` matches a `pinned` policy snapshot after upcasting both to current schema.
pub fn policy_matches_snapshot(pinned: &Value, live: &Value) -> bool {
    let up = |v| upcast_value(v, CURRENT_SCHEMA_VERSION, &[], None);
    up(pinned) == up(live)
}
/// Read `schema_version` from a JSONB value; unversioned legacy blobs default to `0`.
pub fn read_schema_version(value: &Value) -> u32 {
    let raw = value.as_object().and_then(|m| m.get(SCHEMA_VERSION_KEY));
    raw.and_then(Value::as_u64)
        .map_or(0, |v| u32::try_from(v).unwrap_or(u32::MAX))
}
/// Bounded recursive object merge: fills missing keys (`overwrite = false`) or overlays (`true`).
fn merge_maps(dst: &mut Map<String, Value>, src: &Map<String, Value>, overwrite: bool, d: usize) {
    if d >= MAX_DEPTH {
        return;
    }
    for (k, v) in src {
        match (dst.get_mut(k), v.as_object()) {
            (Some(Value::Object(cur)), Some(sv)) => merge_maps(cur, sv, overwrite, d + 1),
            (Some(cur), _) if overwrite => *cur = v.clone(),
            (None, _) => _ = dst.insert(k.clone(), v.clone()),
            _ => {}
        }
    }
}
/// Pure, idempotent forward upcaster: legacy blobs start at `0`, run `steps`
/// monotonically to `target`, fill missing `defs`, and preserve unknown keys.
pub fn upcast_value(raw: &Value, target: u32, steps: &[Upcaster], defs: Option<&Value>) -> Value {
    let Some(mut map) = raw.as_object().cloned() else {
        return raw.clone();
    };
    let mut ver = read_schema_version(raw);
    let final_ver = ver.max(target);
    for _ in 0..MAX_UPCAST_STEPS {
        if ver >= final_ver {
            break;
        }
        for (_, f) in steps.iter().filter(|(from, _)| *from == ver) {
            f(&mut map);
        }
        ver = ver.saturating_add(1);
    }
    if let Some(d) = defs.and_then(Value::as_object) {
        merge_maps(&mut map, d, false, 0);
    }
    map.insert(SCHEMA_VERSION_KEY.to_owned(), final_ver.into());
    Value::Object(map)
}
/// Prepare a setting for write: pass scalars unchanged; upcast `old`, deep-merge `new`
/// preserving omitted sibling keys (pass explicit `null` to clear a field), monotonic `schema_version`.
pub fn prepare_setting_write(
    old: Option<&Value>,
    new: &Value,
    target: u32,
    steps: &[Upcaster],
) -> Value {
    let Some(inc) = new.as_object() else {
        return new.clone();
    };
    let Some(prev) = old.filter(|v| v.is_object()) else {
        return upcast_value(new, target, steps, None);
    };
    let mut out = upcast_value(prev, target, steps, None);
    let ver = read_schema_version(&out)
        .max(read_schema_version(new))
        .max(target);
    if let Value::Object(ref mut m) = out {
        merge_maps(m, inc, true, 0);
        m.insert(SCHEMA_VERSION_KEY.to_owned(), ver.into());
    }
    out
}
/// Return `true` when `key` looks like a secret or credential field name (`-`/`.` normalized).
pub fn is_secret_key(key: &str) -> bool {
    let norm = key.to_ascii_lowercase().replace(['-', '.'], "_");
    norm == "pass" || norm.ends_with("_pass") || SECRET_MARKERS.split(',').any(|m| norm.contains(m))
}
/// Return a copy of `value` with secret object keys replaced by `[REDACTED]`.
pub fn redact_secrets(value: &Value) -> Value {
    /// Recursively mask secret keys in place up to `MAX_DEPTH`.
    fn mask(v: &mut Value, d: usize) {
        match v {
            _ if d >= MAX_DEPTH => *v = json!(REDACTED),
            Value::Object(m) => m.iter_mut().for_each(|(k, x)| {
                if is_secret_key(k) && !x.is_null() {
                    *x = json!(REDACTED);
                } else {
                    mask(x, d + 1);
                }
            }),
            Value::Array(a) => a.iter_mut().for_each(|x| mask(x, d + 1)),
            _ => {}
        }
    }
    let mut out = value.clone();
    mask(&mut out, 0);
    out
}
/// Sorted dotted field paths changed between `before` and `after` (excluding `schema_version`).
pub fn setting_changed_keys(before: Option<&Value>, after: &Value) -> Vec<String> {
    /// Recursively collect dotted paths where `a` differs from `b` up to `MAX_DEPTH`.
    fn walk(b: Option<&Value>, a: &Value, pfx: &str, d: usize, out: &mut BTreeSet<String>) {
        let Some(am) = a.as_object().filter(|_| d < MAX_DEPTH) else {
            if b != Some(a) {
                let key = pfx.trim_end_matches('.');
                out.insert(if key.is_empty() { "$value" } else { key }.to_owned());
            }
            return;
        };
        let bm = b.and_then(Value::as_object);
        for k in am.keys().chain(bm.into_iter().flat_map(Map::keys)) {
            if d == 0 && k == SCHEMA_VERSION_KEY {
                continue;
            }
            let p = format!("{pfx}{k}");
            match (bm.and_then(|m| m.get(k)), am.get(k)) {
                (pr, Some(nx)) if pr != Some(nx) && nx.is_object() => {
                    walk(pr, nx, &format!("{p}."), d + 1, out);
                }
                (pr, nx) if pr != nx => _ = out.insert(p),
                _ => {}
            }
        }
    }
    let mut changed = BTreeSet::new();
    walk(before, after, "", 0, &mut changed);
    changed.into_iter().collect()
}
/// Build secret-redacted `(old_values, new_values)` audit envelopes for a setting change.
pub fn build_setting_audit_payload(
    cat: &str,
    key: &str,
    old: Option<&Value>,
    new: &Value,
    reason: Option<&str>,
) -> (Option<Value>, Value) {
    let sec = is_secret_key(key);
    let mask = |v: &Value| {
        if sec && !v.is_null() {
            json!(REDACTED)
        } else {
            redact_secrets(v)
        }
    };
    let old_env = old.map(|p| json!({"category": cat, "key": key, "schema_version": read_schema_version(p), "value": mask(p)}));
    let new_env = json!({
        "category": cat, "key": key, "old_schema_version": old.map(read_schema_version),
        "schema_version": read_schema_version(new), "changed_keys": setting_changed_keys(old, new),
        "effective_from": "forward_only", "reason": reason, "value": mask(new),
    });
    (old_env, new_env)
}
