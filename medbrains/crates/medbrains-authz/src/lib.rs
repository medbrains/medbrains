//! `medbrains-authz` — unified Zanzibar-style sharing engine.
//!
//! Layer 6 of the access stack (below JWT → typed perms → `roles+access_matrix`
//! → resolve formula → 7 helpers + dept scoping). Per-record fine-grained
//! grants over ~95 entity types via a single `relation_tuples` Postgres
//! table (see migration 129).
//!
//! Design choice: Postgres-native, NOT `SpiceDB` or `OpenFGA`. See RFC-INFRA-2026-002 §A.
//!
//! Trait `AuthzBackend` keeps the swap path open if scale ever demands it. The
//! `SpiceDB` backend lives in `medbrains-authz-spicedb`, so a crate that only asks
//! questions does not compile a gRPC stack.

pub mod backend_pg;
pub mod backend_test;
pub mod caveat;
pub mod classification;
pub mod context;
pub mod decision;
pub mod error;
pub mod field_class;
pub mod registry;
pub mod relations;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub use error::AuthzError;
pub use relations::Relation;

/// One sharing tuple — the unit the engine reads/writes.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelationTuple {
    pub tuple_id: Uuid,
    pub tenant_id: Uuid,
    pub object_type: String,
    pub object_id: Uuid,
    pub relation: String,
    pub subject: Subject,
    pub caveat: Option<serde_json::Value>,
    pub expires_at: Option<chrono::DateTime<chrono::Utc>>,
    pub status: TupleStatus,
    pub granted_by: Uuid,
    pub granted_at: chrono::DateTime<chrono::Utc>,
    pub granted_reason: Option<String>,
    pub source: TupleSource,
    pub derived_from: Option<String>,
}

/// Subject — the principal being granted access. Five kinds.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", content = "id", rename_all = "snake_case")]
pub enum Subject {
    User(Uuid),
    Role(String),
    Department(Uuid),
    Group(Uuid),
    /// Zanzibar userset rewrite — `<object_type>:<object_id>#<relation>`.
    /// Resolves to "any user that holds <relation> on <`object_type>`:<`object_id`>".
    TupleSet(String),
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TupleStatus {
    Active,
    Revoked,
    Superseded,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TupleSource {
    /// Operator-issued grant via the share API.
    Explicit,
    /// Auto-emitted by a DB trigger on an existing assignment column
    /// (e.g. `encounters.attending_physician_id`).
    Derived,
}

/// The context we evaluate against — pulled from JWT claims at request scope.
/// Bypass roles short-circuit before the backend is even called.
#[derive(Debug, Clone)]
pub struct AuthzContext {
    pub tenant_id: Uuid,
    pub user_id: Uuid,
    pub role: String,
    pub department_ids: Vec<Uuid>,
    pub is_bypass: bool,
}

/// Process-lifetime fallback telemetry for dual-engine authorization backends.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct AuthzFallbackStats {
    /// Total times the index engine failed and PostgreSQL answered instead.
    pub fallback_count: u64,
    /// UTC timestamp of the most recent fallback, if any occurred since boot.
    pub last_fallback_at: Option<chrono::DateTime<chrono::Utc>>,
}

/// Backend trait — Postgres in production, in-memory in tests.
#[async_trait]
pub trait AuthzBackend: Send + Sync {
    /// Diagnostic — returns "spicedb", "spicedb+outbox", or "postgres" so the
    /// health endpoint can surface which resolver is in use.
    fn backend_name(&self) -> &'static str {
        "unknown"
    }

    /// Runtime fallback telemetry for operator visibility.
    fn fallback_stats(&self) -> AuthzFallbackStats {
        AuthzFallbackStats::default()
    }

    /// "Does subject hold relation on object?" — the hot path.
    /// Caller passes the `AuthzContext` from JWT + the target object.
    async fn check(
        &self,
        ctx: &AuthzContext,
        relation: Relation,
        object_type: &str,
        object_id: Uuid,
    ) -> Result<bool, AuthzError>;

    /// "List subjects who hold any relation on this object." — for share UI.
    async fn expand(
        &self,
        ctx: &AuthzContext,
        object_type: &str,
        object_id: Uuid,
    ) -> Result<Vec<RelationTuple>, AuthzError>;

    /// "List objects of a type the user can reach." — for filtered list views.
    async fn list_accessible(
        &self,
        ctx: &AuthzContext,
        object_type: &str,
        relation: Relation,
    ) -> Result<Vec<Uuid>, AuthzError>;

    /// Bulk-check N (relation, `object_id`) pairs in one round trip.
    /// Used by list handlers to compute `_perms` for every row in a
    /// single backend call. Returns a `HashMap` keyed on (relation, id).
    ///
    /// Default impl falls back to N individual `check()` calls — slow
    /// but correct. Backends should override for true bulk semantics
    /// (e.g. `SpiceDB` `BulkCheckPermission` gRPC, or single-SQL
    /// LEFT-JOIN-with-`BOOL_OR` for the Postgres fallback).
    async fn bulk_check(
        &self,
        ctx: &AuthzContext,
        items: &[(String, Relation, Uuid)],
    ) -> Result<std::collections::HashMap<(String, Relation, Uuid), bool>, AuthzError> {
        // Fan out via plain `check()`; subclasses override for speed.
        let mut out = std::collections::HashMap::with_capacity(items.len());
        for (object_type, relation, id) in items {
            let allowed = self.check(ctx, *relation, object_type, *id).await?;
            out.insert((object_type.clone(), *relation, *id), allowed);
        }
        Ok(out)
    }

    /// Write a new explicit tuple. Source = `explicit`.
    /// Mirrors the `SpiceDB` / Postgres tuple shape; bundling into a struct
    /// would split the call site of every backend impl with no readability win.
    #[allow(clippy::too_many_arguments)]
    async fn write_tuple(
        &self,
        ctx: &AuthzContext,
        object_type: &str,
        object_id: Uuid,
        relation: Relation,
        subject: Subject,
        expires_at: Option<chrono::DateTime<chrono::Utc>>,
        reason: Option<String>,
    ) -> Result<Uuid, AuthzError>;

    /// Write a tuple with an explicit **raw relation name** — for relations
    /// the `Relation` enum doesn't model (`dept_member`, `ward_member`,
    /// `group_member`, `member`). Otherwise identical to `write_tuple`:
    /// tenant-scoped, audited, idempotent. Returns the durable tuple id
    /// (backends without a durable store return a deterministic synthetic id).
    /// This is what routes call to link a whole department/ward to a patient,
    /// encounter or admission without per-user fan-out.
    #[allow(clippy::too_many_arguments)]
    async fn grant_raw(
        &self,
        ctx: &AuthzContext,
        object_type: &str,
        object_id: Uuid,
        relation_name: &str,
        subject: Subject,
        expires_at: Option<chrono::DateTime<chrono::Utc>>,
        reason: Option<String>,
    ) -> Result<Uuid, AuthzError>;

    /// Revoke a tuple by id (soft delete: status='revoked', audit-friendly).
    async fn revoke_tuple(&self, ctx: &AuthzContext, tuple_id: Uuid) -> Result<(), AuthzError>;

    /// Revoke a tuple by its (object, relation, subject) coordinates —
    /// `SpiceDB` doesn't expose tuple IDs over the wire so this is the
    /// only working revoke path for the `SpiceDB` backend. The Postgres
    /// backend's default impl falls through to the tuple-id-based
    /// `revoke_tuple` after looking up the matching row by coordinates
    /// (see `backend_pg.rs::revoke_specific`).
    async fn revoke_specific(
        &self,
        ctx: &AuthzContext,
        object_type: &str,
        object_id: Uuid,
        relation: Relation,
        subject: Subject,
    ) -> Result<(), AuthzError> {
        let _ = (ctx, object_type, object_id, relation, subject);
        Err(AuthzError::Other(
            "revoke_specific not supported on this backend".to_owned(),
        ))
    }
}
