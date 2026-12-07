//! Module-entitlement enforcement — makes the deployment edition (`hospital_type`) a REAL boundary
//! rather than a cosmetic one.
//!
//! Each tenant's edition seeds a `module_config` row per module with a `status`
//! (`available` / `enabled` / `disabled`); the onboarding wizard and the admin Modules screen let an
//! operator toggle it. Until now the edition only drove which modules the **frontend** shows in the
//! nav — the API for a disabled module still answered if called directly. That makes tiered editions
//! unenforceable: a "Small Clinic" deployment could still reach the eye-hospital, OT or research
//! endpoints. This guard closes that: a module route calls `require_module_enabled` and a request to
//! a module the tenant has switched off is refused.
//!
//! This is a **per-tenant licensing** gate, not a per-user permission — so bypass roles
//! (`super_admin` / `hospital_admin`) do NOT bypass it. A small-clinic admin still did not license
//! the specialty module. It composes on top of `require_permission` (which handles user authority)
//! and RLS (which handles tenancy).
//!
//! Three outcomes, not two (#4891). A database fault is `Unknown` and answers 503 — it never
//! grants a module (the old fail-open) and never refuses one as if unlicensed. Edition modules
//! treat an absent row as on; licensed add-ons (`medbrains_core::onboarding::ADD_ON_MODULES`)
//! need an explicit `enabled`.
//!
//! A brick counts as on only when it **and every brick it needs** (`bricks::with_dependencies`)
//! is on: Pharmacy with Registration switched off answers 403, as the Modules screen would make
//! it. Statuses are read once per tenant into [`CACHE`] for [`TTL`]; a fault is never cached.

use std::collections::HashMap;
use std::hash::BuildHasher;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

pub use super::entitlement_access::{
    BrickAccess, default_read_only_posts, effective_access, module_access_level,
};
use axum::Router;
use axum::extract::{MatchedPath, Request, State};
use axum::http::Method;
use axum::middleware::{Next, from_fn_with_state};
use axum::response::{IntoResponse, Response};
use medbrains_authz::decision::Outcome;
use medbrains_core::bricks;
use medbrains_db::pool::DbError;
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::Claims;
use crate::state::AppState;

/// How long a tenant's module statuses are trusted before they are read again. Another server
/// sees a Modules-screen change within this long; the server that made it sees it at once.
const TTL: Duration = Duration::from_secs(30);
/// Tenants held at most. Past it, expired entries go first, then everything.
const MAX_TENANTS: usize = 4096;

/// One tenant's `module_config` statuses, as read at `read_at`.
struct Statuses {
    read_at: Instant,
    by_code: HashMap<String, String>,
}

/// Per-tenant module statuses. A `std` mutex: it is never held across an `.await`.
static CACHE: Mutex<Option<HashMap<Uuid, Statuses>>> = Mutex::new(None);

/// Pure decision from the stored module status (if any).
fn module_outcome(code: &str, status: Option<&str>) -> Outcome {
    module_access_level(code, status).write_outcome()
}

/// Whether `code` is on given every status of the tenant: it and every brick it needs.
pub fn effective_outcome<S: BuildHasher>(
    code: &str,
    by_code: &HashMap<String, String, S>,
) -> Outcome {
    effective_access(code, by_code).write_outcome()
}

/// What stands in the way of switching `code` on (`turning_on`) or off, as brick ids in table
/// order.
///
/// Switching on, the bricks it needs that are off. Switching off, every brick that needs it and
/// is on as the module check sees it ([`effective_outcome`]): a stored `enabled`, and equally an
/// edition brick nobody set up (no row, or `available`), which answers its API all the same.
/// Leaving those out would let them go dark with no word to the operator.
fn blocker_ids<S: BuildHasher>(
    code: &str,
    turning_on: bool,
    by_code: &HashMap<String, String, S>,
) -> Vec<&'static str> {
    let status = |id: &str| by_code.get(id).map(String::as_str);
    if turning_on {
        bricks::with_dependencies(&[code])
            .into_iter()
            .filter(|id| *id != code && module_outcome(id, status(id)) == Outcome::Deny)
            .collect()
    } else {
        bricks::dependents(code)
            .into_iter()
            .filter(|id| effective_outcome(id, by_code) == Outcome::Allow)
            .collect()
    }
}

/// A brick's name with why it is on, so the operator can tell a brick the hospital switched on
/// from one that answers only because nobody ever set it up. For bricks that are on.
fn named_with_reason<S: BuildHasher>(id: &str, by_code: &HashMap<String, String, S>) -> String {
    let name = bricks::find(id).map_or(id, |b| b.name);
    if by_code.get(id).map(String::as_str) == Some("enabled") {
        format!("{name} (switched on)")
    } else {
        format!("{name} (on, never set up)")
    }
}

/// Display names for brick ids, for writing a row to a brick that has none; an id that names
/// no brick stands for itself.
#[must_use]
pub fn brick_names(ids: &[String]) -> Vec<&str> {
    ids.iter()
        .map(|id| bricks::find(id).map_or(id.as_str(), |b| b.name))
        .collect()
}

/// The module codes one switch of `code` changes, `code` last.
///
/// `together` also switches what stands in the way (see [`blocker_ids`]), so the Modules screen
/// can ask once and switch them in one transaction. Without it a blocked switch is refused.
///
/// # Errors
/// The refusal, naming the bricks in the way, when the switch is blocked and `together` is unset.
pub fn switch_plan<S: BuildHasher>(
    code: &str,
    turning_on: bool,
    together: bool,
    by_code: &HashMap<String, String, S>,
) -> Result<Vec<String>, String> {
    let blockers = blocker_ids(code, turning_on, by_code);
    if !blockers.is_empty() && !together {
        let name = bricks::find(code).map_or(code, |b| b.name);
        let named = |id: &&str| {
            if turning_on {
                bricks::find(id).map_or(*id, |b| b.name).to_owned()
            } else {
                named_with_reason(id, by_code)
            }
        };
        let listed = blockers.iter().map(named).collect::<Vec<_>>().join(", ");
        return Err(if turning_on {
            format!("{name} cannot be switched on: it needs {listed}, switched off.")
        } else {
            format!(
                "{name} cannot be switched off while apps that need it are on: {listed}. \
                 Switch them off first, or together with it."
            )
        });
    }
    Ok(blockers
        .into_iter()
        .chain([code])
        .map(str::to_owned)
        .collect())
}

/// Every live `module_config` status of a tenant. Bounded by the module table (one row per
/// module).
pub async fn read_statuses(
    db: &PgPool,
    tenant_id: Uuid,
) -> Result<HashMap<String, String>, DbError> {
    let mut conn = medbrains_db::pool::tenant_conn(db, &tenant_id).await?;
    Ok(statuses_on(&mut conn, tenant_id).await?)
}

/// The statuses query, on a connection the caller already holds (its own or a transaction's).
async fn statuses_on(
    conn: &mut sqlx::PgConnection,
    tenant_id: Uuid,
) -> Result<HashMap<String, String>, sqlx::Error> {
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT code, status::text FROM module_config \
         WHERE tenant_id = $1 AND deleted_at IS NULL",
    )
    .bind(tenant_id)
    .fetch_all(conn)
    .await?;
    Ok(rows.into_iter().collect())
}

/// Cached access level for `code`, when the tenant's statuses are fresh.
fn cached_access(tenant_id: Uuid, code: &str) -> Option<BrickAccess> {
    CACHE
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .as_ref()?
        .get(&tenant_id)
        .filter(|entry| entry.read_at.elapsed() < TTL)
        .map(|entry| effective_access(code, &entry.by_code))
}

/// Stores a successful read, keeping the cache within [`MAX_TENANTS`].
fn remember(tenant_id: Uuid, by_code: HashMap<String, String>) {
    let mut guard = CACHE.lock().unwrap_or_else(PoisonError::into_inner);
    let map = guard.get_or_insert_with(HashMap::new);
    if map.len() >= MAX_TENANTS {
        map.retain(|_, entry| entry.read_at.elapsed() < TTL);
    }
    if map.len() >= MAX_TENANTS {
        // ponytail: drop everything when full of live entries; an LRU if 4096 busy tenants
        // on one server ever happens.
        map.clear();
    }
    map.insert(
        tenant_id,
        Statuses {
            read_at: Instant::now(),
            by_code,
        },
    );
    drop(guard);
}

/// Forgets a tenant's cached statuses. Call after any write to its `module_config`.
pub fn invalidate_modules(tenant_id: Uuid) {
    if let Some(map) = CACHE
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .as_mut()
    {
        map.remove(&tenant_id);
    }
}

/// Resolve a tenant's [`BrickAccess`] for `code` (cached for [`TTL`]; DB faults are never cached).
pub async fn module_access(db: &PgPool, tenant_id: Uuid, code: &str) -> BrickAccess {
    if let Some(access) = cached_access(tenant_id, code) {
        return access;
    }
    match read_statuses(db, tenant_id).await {
        Ok(by_code) => {
            let access = effective_access(code, &by_code);
            remember(tenant_id, by_code);
            access
        }
        Err(err) => {
            tracing::error!(target: "authz", error = %err, module = code,
                "module entitlement unreadable — refusing as 503, not as unlicensed");
            BrickAccess::Unknown
        }
    }
}

/// Whether the tenant has write-capable module `code`.
pub async fn module_entitlement(db: &PgPool, tenant_id: Uuid, code: &str) -> Outcome {
    module_access(db, tenant_id, code).await.write_outcome()
}

/// Whether the tenant has module `code`, read on the caller's transaction.
///
/// For work that runs inside another module's write (an automatic charge from an OPD visit),
/// where no pool connection should be taken mid-transaction. A read error comes back as the
/// error, never as on or off; the caller's transaction is then aborted, so callers that must
/// survive it read inside a savepoint. Uses and fills the same per-tenant cache.
///
/// # Errors
/// The `module_config` read failed.
pub async fn module_enabled_in_tx(
    conn: &mut sqlx::PgConnection,
    tenant_id: Uuid,
    code: &str,
) -> Result<bool, sqlx::Error> {
    if let Some(access) = cached_access(tenant_id, code) {
        return Ok(access == BrickAccess::ReadWrite);
    }
    let by_code = statuses_on(conn, tenant_id).await?;
    let on = effective_access(code, &by_code) == BrickAccess::ReadWrite;
    remember(tenant_id, by_code);
    Ok(on)
}

/// Require the tenant to have write-capable module `code` (`ReadWrite`).
///
/// Returns `403` when disabled, provisioning, `read_only_archive`, or an unlicensed add-on,
/// and `503` when the licence could not be read. Call after `require_permission`.
///
/// Read-only / GET handlers on non-`gated()` routers that must stay open during
/// `read_only_archive` should call [`require_module_read`] or [`require_module_access`].
pub async fn require_module_enabled(
    db: &PgPool,
    tenant_id: Uuid,
    code: &str,
) -> Result<(), AppError> {
    outcome_to_result(module_entitlement(db, tenant_id, code).await, code)
}

/// Require the tenant to have read access to module `code` (`ReadWrite` or `ReadOnlyArchive`).
///
/// Use on non-`gated()` GET/viewing/export handlers that must stay reachable during
/// statutory `read_only_archive` retention.
pub async fn require_module_read(db: &PgPool, tenant_id: Uuid, code: &str) -> Result<(), AppError> {
    let outcome = module_access(db, tenant_id, code).await.read_outcome();
    outcome_to_result(outcome, code)
}

/// Method-aware module gate for handlers outside [`gated`] routers.
///
/// Matches [`brick_gate`]: allows safe reads (and explicit read-only `POST` opt-in) under
/// `read_only_archive`, rejects mutations with `403`, and fails closed with `503` on DB faults.
pub async fn require_module_access(
    db: &PgPool,
    tenant_id: Uuid,
    code: &str,
    method: &Method,
    opt_in_post: bool,
) -> Result<(), AppError> {
    let access = module_access(db, tenant_id, code).await;
    if access.allows_request(method, opt_in_post) {
        return Ok(());
    }
    outcome_to_result(access.write_outcome(), code)
}

/// Convert a binary entitlement [`Outcome`] into a handler `Result`.
fn outcome_to_result(outcome: Outcome, code: &str) -> Result<(), AppError> {
    match outcome {
        Outcome::Allow => Ok(()),
        Outcome::Deny => Err(AppError::Forbidden),
        Outcome::Unknown => Err(AppError::ServiceUnavailable(format!(
            "could not check whether the {code} module is licensed — try again shortly"
        ))),
    }
}

/// Puts a whole brick's router behind its module switch.
///
/// Every route answers 403 while the brick is off and 503 while its status cannot be read. A
/// request without `Claims` (a public route) passes untouched — its handler decides. Bypass roles do not bypass it: it is
/// licensing, not authority. A route layer, so it runs after the auth layer has set `Claims`.
pub fn gated(code: &'static str, router: Router<AppState>, state: &AppState) -> Router<AppState> {
    gated_with_read_only_posts(code, router, default_read_only_posts(code), state)
}

/// Like [`gated`], plus an explicit allowlist of matched route templates whose `POST`
/// handlers remain reachable during `read_only_archive` (for statutory print/export routes).
pub fn gated_with_read_only_posts(
    code: &'static str,
    router: Router<AppState>,
    read_only_posts: &'static [&'static str],
    state: &AppState,
) -> Router<AppState> {
    router.route_layer(from_fn_with_state(
        (state.clone(), code, read_only_posts),
        brick_gate,
    ))
}

/// The middleware behind [`gated`]: allows safe reads and allowlisted read-only `POST`
/// routes under `read_only_archive`.
async fn brick_gate(
    State((state, code, read_only_posts)): State<(AppState, &'static str, &'static [&'static str])>,
    request: Request,
    next: Next,
) -> Response {
    let Some(tenant_id) = request.extensions().get::<Claims>().map(|c| c.tenant_id) else {
        return next.run(request).await;
    };
    let access = module_access(&state.db, tenant_id, code).await;
    let opt_in_post = request
        .extensions()
        .get::<MatchedPath>()
        .is_some_and(|matched| read_only_posts.contains(&matched.as_str()));
    if access.allows_request(request.method(), opt_in_post) {
        return next.run(request).await;
    }
    match access {
        BrickAccess::Unknown => AppError::ServiceUnavailable(format!(
            "could not check whether the {code} module is licensed — try again shortly"
        ))
        .into_response(),
        BrickAccess::ReadOnlyArchive | BrickAccess::Denied => AppError::Forbidden.into_response(),
        BrickAccess::ReadWrite => next.run(request).await,
    }
}

#[cfg(test)]
mod tests {
    use medbrains_authz::decision::Outcome;

    use std::collections::HashMap;

    use super::{effective_outcome, module_outcome, switch_plan};

    fn statuses(rows: &[(&str, &str)]) -> HashMap<String, String> {
        rows.iter()
            .map(|(c, s)| ((*c).to_owned(), (*s).to_owned()))
            .collect()
    }

    /// Decision recorded in docs/DECISIONS.md: a brick is on only with everything it needs.
    #[test]
    fn a_brick_is_off_when_a_brick_it_needs_is_off() {
        let off = statuses(&[("registration", "disabled"), ("pharmacy", "enabled")]);
        assert_eq!(effective_outcome("pharmacy", &off), Outcome::Deny);
        assert_eq!(effective_outcome("hr", &off), Outcome::Allow);
        let on = statuses(&[("pharmacy", "enabled")]);
        assert_eq!(effective_outcome("pharmacy", &on), Outcome::Allow);
        assert_eq!(effective_outcome("not_a_brick", &off), Outcome::Allow);
    }

    #[test]
    fn registration_cannot_go_off_while_pharmacy_is_on() {
        let on = statuses(&[("registration", "enabled"), ("pharmacy", "enabled")]);
        let refused = switch_plan("registration", false, false, &on)
            .err()
            .unwrap_or_default();
        assert!(refused.contains("Pharmacy"), "{refused}");
        let alone = statuses(&[("pharmacy", "enabled"), ("registration", "disabled")]);
        let refused = switch_plan("pharmacy", true, false, &alone)
            .err()
            .unwrap_or_default();
        assert!(refused.contains("Patient Registration"), "{refused}");
        assert_eq!(
            switch_plan("pharmacy", false, false, &on),
            Ok(vec!["pharmacy".to_owned()])
        );
    }

    /// The Registration + OPD hospital: Maternity was never set up (no row) and Operation Theatre
    /// has the seed's `available`. Both answer their API, so both are named, marked apart from a
    /// brick the hospital switched on, and `together` takes them along so the switch is possible.
    #[test]
    fn a_brick_that_is_on_because_nobody_set_it_up_is_named_and_can_go_off_together() {
        let small = statuses(&[
            ("registration", "enabled"),
            ("opd", "enabled"),
            ("ipd", "enabled"),
            ("nursing", "enabled"),
            ("ot", "available"),
            ("diet", "disabled"),
        ]);
        let refused = switch_plan("ipd", false, false, &small)
            .err()
            .unwrap_or_default();
        for named in [
            "Nursing Station (switched on)",
            "Operation Theatre (on, never set up)",
            "Maternity (on, never set up)",
        ] {
            assert!(refused.contains(named), "{named} missing: {refused}");
        }
        assert!(!refused.contains("Diet"), "Diet is off: {refused}");
        let plan = switch_plan("ipd", false, true, &small).unwrap_or_default();
        for code in ["nursing", "ot", "maternity"] {
            assert!(plan.iter().any(|c| c == code), "{code} missing: {plan:?}");
        }
        assert_eq!(plan.last().map(String::as_str), Some("ipd"));
        assert!(!plan.iter().any(|c| c == "diet"), "{plan:?}");
    }

    /// A licensed add-on with no row is off, so it neither blocks nor is switched.
    #[test]
    fn an_add_on_nobody_bought_is_not_named() {
        let on = statuses(&[("registration", "enabled")]);
        let refused = switch_plan("registration", false, false, &on)
            .err()
            .unwrap_or_default();
        assert!(
            refused.contains("OPD / Outpatient (on, never set up)"),
            "{refused}"
        );
        assert!(!refused.contains("Patient Companion"), "{refused}");
        let plan = switch_plan("registration", false, true, &on).unwrap_or_default();
        assert!(!plan.iter().any(|c| c == "companion"), "{plan:?}");
    }

    #[test]
    fn explicit_disabled_blocks_core_and_add_on() {
        assert_eq!(module_outcome("ot", Some("disabled")), Outcome::Deny);
        assert_eq!(module_outcome("companion", Some("disabled")), Outcome::Deny);
    }

    #[test]
    fn explicit_enabled_allows_core_and_add_on() {
        assert_eq!(module_outcome("ot", Some("enabled")), Outcome::Allow);
        assert_eq!(module_outcome("companion", Some("enabled")), Outcome::Allow);
    }

    #[test]
    fn core_module_absent_or_available_is_on() {
        assert_eq!(module_outcome("ot", None), Outcome::Allow);
        assert_eq!(module_outcome("ot", Some("available")), Outcome::Allow);
    }

    #[test]
    fn add_on_absent_available_or_coming_soon_is_refused() {
        assert_eq!(module_outcome("companion", None), Outcome::Deny);
        assert_eq!(
            module_outcome("companion", Some("available")),
            Outcome::Deny
        );
        assert_eq!(
            module_outcome("companion", Some("coming_soon")),
            Outcome::Deny
        );
    }
}
