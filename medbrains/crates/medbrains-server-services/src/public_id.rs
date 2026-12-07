//! Server-edge opaque public ID service with legacy UUID dual-accept rollout.
//!
//! Wraps [`medbrains_crypto::public_id::PublicIdCodec`] with `Uuid` ergonomics,
//! environment configuration (`PUBLIC_ID_SECRET`, `PUBLIC_ID_PREVIOUS_SECRET`,
//! `PUBLIC_ID_KEY_VERSION`, `PUBLIC_ID_STRICT`), and `AppError::BadRequest`
//! mapping so route handlers never leak raw PostgreSQL UUIDs to browsers.

use std::sync::OnceLock;

use medbrains_crypto::public_id::{EntityKind, PublicIdCodec, PublicIdKeyRing};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use medbrains_server_core::error::AppError;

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
    /// fallback), optional `PUBLIC_ID_PREVIOUS_SECRET` for rotation, and
    /// `PUBLIC_ID_STRICT` (`false` during dual-accept migration).
    ///
    /// # Errors
    /// Returns [`AppError::Internal`] if neither secret is configured or ring setup fails.
    pub fn from_env() -> Result<Self, AppError> {
        let active_version = std::env::var("PUBLIC_ID_KEY_VERSION")
            .ok()
            .and_then(|v| v.parse::<u8>().ok())
            .unwrap_or(1);
        let primary = std::env::var("PUBLIC_ID_SECRET").ok();
        let previous = std::env::var("PUBLIC_ID_PREVIOUS_SECRET").ok();
        let jwt_fallback = std::env::var("JWT_SECRET").ok();
        let strict_opaque = std::env::var("PUBLIC_ID_STRICT")
            .is_ok_and(|v| matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes"));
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
    /// Returns [`AppError::Internal`] if secret material is missing or invalid.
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
            let prev_bytes = derive_key_bytes(prev.as_bytes(), b"medbrains:public-id:secret:v1");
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
pub fn init_global(service: PublicIdService) {
    let _ = GLOBAL_PUBLIC_ID.set(service);
}

/// Return the process-wide [`PublicIdService`] if initialized.
#[must_use]
pub fn global() -> Option<&'static PublicIdService> {
    GLOBAL_PUBLIC_ID.get()
}

/// Resolve primary secret or derive a domain-separated key from the JWT secret fallback.
fn resolve_secret(primary: Option<&str>, jwt_fallback: Option<&str>) -> Result<Vec<u8>, AppError> {
    if let Some(val) = primary.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(derive_key_bytes(
            val.as_bytes(),
            b"medbrains:public-id:secret:v1",
        ));
    }
    if let Some(val) = jwt_fallback.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(derive_key_bytes(
            val.as_bytes(),
            b"medbrains:public-id:fallback-from-jwt",
        ));
    }
    Err(AppError::Internal(
        "PUBLIC_ID_SECRET or JWT_SECRET must be set".into(),
    ))
}

/// Always domain-separate into a 32-byte key via SHA-256 so fallback secrets are never reused raw.
fn derive_key_bytes(raw: &[u8], domain: &[u8]) -> Vec<u8> {
    let mut hasher = Sha256::new();
    hasher.update(domain);
    hasher.update(raw);
    hasher.finalize().to_vec()
}

#[cfg(test)]
mod tests {
    use medbrains_crypto::public_id::EntityKind;
    use uuid::Uuid;

    use medbrains_server_core::error::AppError;

    use super::{PublicIdService, global, init_global};

    #[test]
    fn dual_accept_rotation_and_strict_mode_behave_correctly() -> Result<(), AppError> {
        let tenant = Uuid::from_u128(101);
        let patient = Uuid::from_u128(202);
        let v1_svc = PublicIdService::from_inputs(1, Some("old-primary-secret"), None, None, true)?;
        let v1_token = v1_svc.encode(tenant, EntityKind::Patient, patient)?;
        let dual = PublicIdService::from_inputs(
            2,
            Some("new-primary-secret"),
            Some("old-primary-secret"),
            None,
            false,
        )?;
        assert_eq!(
            dual.decode(tenant, EntityKind::Patient, &v1_token)?,
            patient
        );
        let strict =
            PublicIdService::from_inputs(1, None, None, Some("jwt-secret-fallback"), true)?;
        assert!(!dual.is_strict());
        assert!(strict.is_strict());
        assert!(PublicIdService::from_inputs(1, None, None, None, false).is_err());

        let opaque = dual.encode(tenant, EntityKind::Patient, patient)?;
        assert_eq!(dual.decode(tenant, EntityKind::Patient, &opaque)?, patient);
        assert_eq!(
            dual.decode(tenant, EntityKind::Patient, &patient.to_string())?,
            patient
        );
        assert!(dual.decode(tenant, EntityKind::Encounter, &opaque).is_err());

        let strict_opaque = strict.encode(tenant, EntityKind::Patient, patient)?;
        assert_eq!(
            strict.decode(tenant, EntityKind::Patient, &strict_opaque)?,
            patient
        );
        assert!(
            strict
                .decode(tenant, EntityKind::Patient, &patient.to_string())
                .is_err()
        );

        init_global(dual);
        assert!(global().is_some());
        Ok(())
    }
}
