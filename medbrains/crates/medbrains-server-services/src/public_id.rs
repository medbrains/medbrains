//! Server-edge opaque public ID service with legacy UUID dual-accept rollout.
//!
//! Wraps [`medbrains_crypto::public_id::PublicIdCodec`] with `Uuid` ergonomics,
//! environment configuration (`PUBLIC_ID_SECRET`, `PUBLIC_ID_PREVIOUS_SECRET`,
//! `PUBLIC_ID_KEY_VERSION`, `PUBLIC_ID_STRICT`), and `AppError::BadRequest`
//! mapping so route handlers never leak raw PostgreSQL UUIDs to browsers.

use std::sync::OnceLock;

use medbrains_crypto::public_id::{EntityKind, PublicIdCodec, PublicIdKeyRing};
use medbrains_server_core::error::AppError;
use sha2::{Digest, Sha256};
use uuid::Uuid;

const MIN_SECRET_BYTES: usize = 32;
const KEY_DOMAIN: &[u8] = b"medbrains:public-id:secret:v1";

static GLOBAL_PUBLIC_ID: OnceLock<PublicIdService> = OnceLock::new();

/// Server-wide opaque ID encoder/decoder plus dual-accept rollout flag.
#[derive(Debug, Clone)]
pub struct PublicIdService {
    codec: PublicIdCodec,
    strict_opaque: bool,
}

impl PublicIdService {
    /// Construct a service from an explicit codec and strictness flag.
    #[must_use]
    pub const fn new(codec: PublicIdCodec, strict_opaque: bool) -> Self {
        Self {
            codec,
            strict_opaque,
        }
    }

    /// Build a service from `PUBLIC_ID_SECRET` (or domain-separated `JWT_SECRET`
    /// fallback), optional `PUBLIC_ID_PREVIOUS_SECRET` for rotation,
    /// `PUBLIC_ID_KEY_VERSION` (defaults to `1` when unset/empty), and
    /// `PUBLIC_ID_STRICT` (`false` during dual-accept migration).
    ///
    /// # Errors
    /// Returns [`AppError::Internal`] if secrets are missing/too short, version is unparseable,
    /// or key-ring setup fails.
    pub fn from_env() -> Result<Self, AppError> {
        let active_version =
            parse_key_version(std::env::var("PUBLIC_ID_KEY_VERSION").ok().as_deref())?;
        let primary = std::env::var("PUBLIC_ID_SECRET").ok();
        let previous = std::env::var("PUBLIC_ID_PREVIOUS_SECRET").ok();
        let jwt_fallback = std::env::var("JWT_SECRET").ok();
        let strict_opaque = parse_strict_flag(std::env::var("PUBLIC_ID_STRICT").ok().as_deref());
        Self::from_inputs(
            active_version,
            primary.as_deref(),
            previous.as_deref(),
            jwt_fallback.as_deref(),
            strict_opaque,
        )
    }

    /// Pure constructor from resolved config inputs (tested directly without mutating process env).
    ///
    /// # Errors
    /// Returns [`AppError::Internal`] if secret material is missing, `< 32` bytes, or invalid.
    pub fn from_inputs(
        active_version: u8,
        primary: Option<&str>,
        previous: Option<&str>,
        jwt_fallback: Option<&str>,
        strict_opaque: bool,
    ) -> Result<Self, AppError> {
        let secret = resolve_secret(primary, jwt_fallback)?;
        let mut ring = PublicIdKeyRing::from_secret(active_version, &secret)
            .map_err(|_| AppError::Internal("Invalid PUBLIC_ID_SECRET configuration".into()))?;
        if let Some(prev) = previous.map(str::trim).filter(|s| !s.is_empty()) {
            let prev_version = active_version.checked_sub(1).ok_or_else(|| {
                AppError::Internal("PUBLIC_ID_KEY_VERSION must be >= 1 when rotating".into())
            })?;
            let prev_bytes = derive_key_bytes(prev.as_bytes())?;
            ring = ring
                .with_retired_secret(prev_version, &prev_bytes)
                .map_err(|_| AppError::Internal("Invalid PUBLIC_ID_PREVIOUS_SECRET".into()))?;
        }
        Ok(Self::new(PublicIdCodec::new(ring), strict_opaque))
    }

    /// Whether raw legacy UUIDs are rejected at the HTTP boundary.
    #[must_use]
    pub const fn is_strict(&self) -> bool {
        self.strict_opaque
    }

    /// Encode an internal PostgreSQL `Uuid` into `<prefix>_<token>`.
    ///
    /// # Errors
    /// Returns [`AppError::Internal`] if encoding fails.
    pub fn encode(&self, tenant_id: Uuid, kind: EntityKind, id: Uuid) -> Result<String, AppError> {
        self.codec
            .encode(*tenant_id.as_bytes(), kind, *id.as_bytes())
            .map_err(|_| AppError::Internal("Failed to encode public identifier".into()))
    }

    /// Decode a browser-supplied `<prefix>_<token>` (or legacy raw `Uuid` when
    /// `strict_opaque` is `false`) into the internal PostgreSQL `Uuid`.
    ///
    /// # Errors
    /// Returns [`AppError::BadRequest`] on invalid, tampered, wrong-tenant, or
    /// wrong-prefix identifiers (and on raw UUIDs when `strict_opaque` is `true`).
    pub fn decode(&self, tenant_id: Uuid, kind: EntityKind, raw: &str) -> Result<Uuid, AppError> {
        let trimmed = raw.trim();
        if let Ok(bytes) = self.codec.decode(*tenant_id.as_bytes(), kind, trimmed) {
            return Ok(Uuid::from_bytes(bytes));
        }
        if !self.strict_opaque
            && let Ok(legacy) = Uuid::parse_str(trimmed)
        {
            return Ok(legacy);
        }
        Err(AppError::BadRequest(format!(
            "Invalid {} identifier",
            kind.prefix()
        )))
    }
}

/// Initialize the process-wide [`PublicIdService`] at server startup.
/// Returns `true` when installed, or `false` if already initialized.
pub fn init_global(service: PublicIdService) -> bool {
    GLOBAL_PUBLIC_ID.set(service).is_ok()
}

/// Return the process-wide [`PublicIdService`] if initialized.
#[must_use]
pub fn global() -> Option<&'static PublicIdService> {
    GLOBAL_PUBLIC_ID.get()
}

/// Parse `PUBLIC_ID_KEY_VERSION`, failing closed on malformed non-empty values.
fn parse_key_version(raw: Option<&str>) -> Result<u8, AppError> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(1);
    };
    trimmed
        .parse::<u8>()
        .map_err(|_| AppError::Internal("PUBLIC_ID_KEY_VERSION must be an integer 0..=255".into()))
}

/// Parse `PUBLIC_ID_STRICT` truthy flags (`1`, `true`, `yes`, case-insensitive).
fn parse_strict_flag(raw: Option<&str>) -> bool {
    raw.map(str::trim)
        .is_some_and(|v| matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
}

/// Resolve primary secret or domain-separated `JWT_SECRET` fallback.
/// Uses the same domain so rotating `JWT_SECRET` into `PUBLIC_ID_PREVIOUS_SECRET` works seamlessly.
fn resolve_secret(primary: Option<&str>, jwt_fallback: Option<&str>) -> Result<Vec<u8>, AppError> {
    if let Some(val) = primary.map(str::trim).filter(|s| !s.is_empty()) {
        return derive_key_bytes(val.as_bytes());
    }
    if let Some(val) = jwt_fallback.map(str::trim).filter(|s| !s.is_empty()) {
        return derive_key_bytes(val.as_bytes());
    }
    Err(AppError::Internal(
        "PUBLIC_ID_SECRET or JWT_SECRET must be set".into(),
    ))
}

/// Enforce the 32-byte minimum entropy floor BEFORE domain-separated SHA-256 derivation.
fn derive_key_bytes(raw: &[u8]) -> Result<Vec<u8>, AppError> {
    if raw.len() < MIN_SECRET_BYTES {
        return Err(AppError::Internal(
            "PUBLIC_ID_SECRET / JWT_SECRET must be at least 32 bytes".into(),
        ));
    }
    let mut hasher = Sha256::new();
    hasher.update(KEY_DOMAIN);
    hasher.update(raw);
    Ok(hasher.finalize().to_vec())
}

#[cfg(test)]
mod tests {
    use medbrains_crypto::public_id::EntityKind;
    use medbrains_server_core::error::AppError;
    use uuid::Uuid;

    use super::{PublicIdService, global, init_global, parse_key_version, parse_strict_flag};

    #[test]
    fn dual_accept_rotation_entropy_and_parsing_behave_correctly() -> Result<(), AppError> {
        let tenant = Uuid::from_u128(101);
        let patient = Uuid::from_u128(202);
        let old_jwt = "legacy-jwt-secret-at-least-32-bytes-long";
        let new_primary = "dedicated-public-id-secret-32-bytes-plus";

        assert_eq!(parse_key_version(None)?, 1);
        assert_eq!(parse_key_version(Some(" 2 "))?, 2);
        assert!(parse_key_version(Some("v2")).is_err());
        assert!(parse_key_version(Some("256")).is_err());
        assert!(parse_strict_flag(Some(" true ")));
        assert!(!parse_strict_flag(Some("false")));
        assert!(PublicIdService::from_inputs(1, Some("too-short"), None, None, true).is_err());
        assert!(
            PublicIdService::from_inputs(0, Some(new_primary), Some(old_jwt), None, true).is_err()
        );
        assert!(PublicIdService::from_inputs(1, None, None, None, false).is_err());

        // Rotate seamlessly from JWT_SECRET fallback (v1) to dedicated PUBLIC_ID_SECRET (v2).
        let v1_jwt = PublicIdService::from_inputs(1, None, None, Some(old_jwt), true)?;
        let v1_token = v1_jwt.encode(tenant, EntityKind::Patient, patient)?;
        let dual = PublicIdService::from_inputs(2, Some(new_primary), Some(old_jwt), None, false)?;
        assert!(!dual.is_strict());
        assert!(v1_jwt.is_strict());
        assert_eq!(
            dual.decode(tenant, EntityKind::Patient, &v1_token)?,
            patient
        );

        let v2_token = dual.encode(tenant, EntityKind::Patient, patient)?;
        assert_eq!(
            dual.decode(tenant, EntityKind::Patient, &v2_token)?,
            patient
        );
        assert_eq!(
            dual.decode(tenant, EntityKind::Patient, &patient.to_string())?,
            patient
        );
        assert!(
            dual.decode(tenant, EntityKind::Encounter, &v2_token)
                .is_err()
        );
        assert!(
            v1_jwt
                .decode(tenant, EntityKind::Patient, &patient.to_string())
                .is_err()
        );

        assert!(init_global(dual.clone()));
        assert!(!init_global(dual));
        assert!(global().is_some());
        Ok(())
    }
}
