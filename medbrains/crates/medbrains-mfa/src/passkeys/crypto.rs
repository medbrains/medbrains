//! Pure WebAuthn Level 2 cryptographic verification for passkey enrollment and
//! biometric / hardware-key clinical signing step-up (ES256 P-256 and `EdDSA` Ed25519).

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use medbrains_crypto::keys::{ed25519_public_key, verify_strict};
use medbrains_server_core::error::AppError;
use ring::signature::{ECDSA_P256_SHA256_ASN1, UnparsedPublicKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};

/// COSE algorithm identifier for ECDSA w/ SHA-256 over P-256.
pub(super) const COSE_ALG_ES256: i32 = -7;
/// COSE algorithm identifier for `EdDSA` over Ed25519.
pub(super) const COSE_ALG_EDDSA: i32 = -8;

const FLAG_UP: u8 = 0x01;
const FLAG_UV: u8 = 0x04;

/// Fixed ASN.1 DER `SubjectPublicKeyInfo` header for an uncompressed P-256 key (26 bytes + 65-byte point).
const P256_SPKI_PREFIX: [u8; 26] = [
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a,
    0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
];

/// Fixed ASN.1 DER `SubjectPublicKeyInfo` header for an Ed25519 key (12 bytes + 32-byte key).
const ED25519_SPKI_PREFIX: [u8; 12] = [
    0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
];

#[derive(Debug, Deserialize)]
struct ClientData {
    #[serde(rename = "type")]
    kind: String,
    challenge: String,
    origin: String,
}

/// Decodes a base64url (no padding) string into bytes.
pub(super) fn decode_b64url(field: &str, value: &str) -> Result<Vec<u8>, AppError> {
    URL_SAFE_NO_PAD
        .decode(value.trim_end_matches('='))
        .map_err(|_| AppError::BadRequest(format!("invalid base64url in {field}")))
}

/// Extracts raw public-key bytes from a WebAuthn `getPublicKey()` SPKI DER buffer.
pub(super) fn extract_spki_public_key(cose_alg: i32, spki: &[u8]) -> Result<Vec<u8>, AppError> {
    match cose_alg {
        COSE_ALG_ES256 => {
            let point = spki
                .strip_prefix(&P256_SPKI_PREFIX)
                .filter(|p| p.len() == 65 && p[0] == 0x04)
                .ok_or_else(|| AppError::BadRequest("invalid P-256 public key".to_owned()))?;
            Ok(point.to_vec())
        }
        COSE_ALG_EDDSA => {
            let key = spki
                .strip_prefix(&ED25519_SPKI_PREFIX)
                .ok_or_else(|| AppError::BadRequest("invalid Ed25519 public key".to_owned()))?;
            ed25519_public_key(key, "passkey Ed25519 public key")
                .map_err(|_| AppError::BadRequest("invalid Ed25519 key point".to_owned()))?;
            Ok(key.to_vec())
        }
        _ => Err(AppError::BadRequest(
            "unsupported passkey algorithm (use ES256 or Ed25519)".to_owned(),
        )),
    }
}

/// Verifies WebAuthn `clientDataJSON` type, single-use challenge, and exact origin.
pub(super) fn verify_client_data(
    client_data_json: &[u8],
    expected_type: &str,
    expected_challenge: &str,
    expected_origin: &str,
) -> Result<(), AppError> {
    let parsed: ClientData = serde_json::from_slice(client_data_json)
        .map_err(|_| AppError::BadRequest("malformed clientDataJSON".to_owned()))?;
    if parsed.kind != expected_type {
        return Err(AppError::ForbiddenReason(
            "passkey ceremony mismatch".to_owned(),
        ));
    }
    if parsed.challenge != expected_challenge {
        return Err(AppError::ForbiddenReason(
            "passkey challenge mismatch".to_owned(),
        ));
    }
    if parsed.origin != expected_origin {
        return Err(AppError::ForbiddenReason(
            "passkey origin mismatch".to_owned(),
        ));
    }
    Ok(())
}

/// Verifies WebAuthn `authenticatorData` RP ID hash and UP/UV flags; returns `signCount`.
pub(super) fn verify_authenticator_data(
    auth_data: &[u8],
    rp_id: &str,
    require_uv: bool,
) -> Result<u32, AppError> {
    if auth_data.len() < 37 {
        return Err(AppError::BadRequest(
            "authenticatorData too short".to_owned(),
        ));
    }
    let expected_rp_hash = Sha256::digest(rp_id.as_bytes());
    if auth_data[..32] != expected_rp_hash[..] {
        return Err(AppError::ForbiddenReason(
            "passkey RP ID mismatch".to_owned(),
        ));
    }
    let flags = auth_data[32];
    if flags & FLAG_UP == 0 {
        return Err(AppError::ForbiddenReason(
            "passkey user presence not confirmed".to_owned(),
        ));
    }
    if require_uv && (flags & FLAG_UV == 0) {
        return Err(AppError::ForbiddenReason(
            "passkey biometric or PIN verification required".to_owned(),
        ));
    }
    let count_bytes: [u8; 4] = auth_data[33..37]
        .try_into()
        .map_err(|_| AppError::BadRequest("invalid signCount".to_owned()))?;
    Ok(u32::from_be_bytes(count_bytes))
}

/// Verifies a WebAuthn assertion signature over `authenticatorData || SHA-256(clientDataJSON)`.
pub(super) fn verify_assertion_signature(
    cose_alg: i32,
    public_key: &[u8],
    auth_data: &[u8],
    client_data_json: &[u8],
    signature: &[u8],
) -> Result<(), AppError> {
    let client_hash = Sha256::digest(client_data_json);
    let mut signed = Vec::with_capacity(auth_data.len() + 32);
    signed.extend_from_slice(auth_data);
    signed.extend_from_slice(&client_hash);

    match cose_alg {
        COSE_ALG_ES256 => UnparsedPublicKey::new(&ECDSA_P256_SHA256_ASN1, public_key)
            .verify(&signed, signature)
            .map_err(|_| {
                AppError::ForbiddenReason("passkey signature verification failed".to_owned())
            }),
        COSE_ALG_EDDSA => {
            let vk = ed25519_public_key(public_key, "stored Ed25519 passkey")
                .map_err(|_| AppError::Internal("stored Ed25519 key invalid".to_owned()))?;
            verify_strict(&vk, &signed, signature, "passkey Ed25519 signature").map_err(|_| {
                AppError::ForbiddenReason("passkey signature verification failed".to_owned())
            })
        }
        _ => Err(AppError::BadRequest(
            "unsupported passkey algorithm".to_owned(),
        )),
    }
}

/// Derives `(origin, rp_id)` from the request's `Origin` header (HTTPS or localhost only).
pub(super) fn origin_and_rp_id(origin_header: Option<&str>) -> Result<(String, String), AppError> {
    let raw = origin_header
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::BadRequest("Origin header required for passkeys".to_owned()))?;
    let parsed = url::Url::parse(raw)
        .map_err(|_| AppError::BadRequest("invalid Origin header".to_owned()))?;
    let host = parsed
        .host_str()
        .ok_or_else(|| AppError::BadRequest("Origin missing host".to_owned()))?;
    let allowed = parsed.scheme() == "https"
        || (parsed.scheme() == "http" && matches!(host, "localhost" | "127.0.0.1"));
    if !allowed {
        return Err(AppError::ForbiddenReason(
            "Passkeys require HTTPS (or localhost for local development).".to_owned(),
        ));
    }
    Ok((parsed.origin().ascii_serialization(), host.to_owned()))
}

#[cfg(test)]
mod tests {
    use ring::rand::SystemRandom;
    use ring::signature::{
        ECDSA_P256_SHA256_ASN1_SIGNING, EcdsaKeyPair, Ed25519KeyPair, KeyPair as _,
    };
    use sha2::{Digest, Sha256};

    use super::{
        COSE_ALG_EDDSA, COSE_ALG_ES256, ED25519_SPKI_PREFIX, FLAG_UP, FLAG_UV, P256_SPKI_PREFIX,
        extract_spki_public_key, origin_and_rp_id, verify_assertion_signature,
        verify_authenticator_data, verify_client_data,
    };

    #[test]
    fn es256_end_to_end_assertion_verifies_and_rejects_tamper() -> Result<(), String> {
        let rng = SystemRandom::new();
        let pkcs8 = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_ASN1_SIGNING, &rng)
            .map_err(|e| format!("generate p256: {e:?}"))?;
        let kp = EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_ASN1_SIGNING, pkcs8.as_ref(), &rng)
            .map_err(|e| format!("load p256: {e:?}"))?;
        let mut spki = Vec::from(P256_SPKI_PREFIX);
        spki.extend_from_slice(kp.public_key().as_ref());
        let pub_bytes =
            extract_spki_public_key(COSE_ALG_ES256, &spki).map_err(|e| format!("spki: {e:?}"))?;

        let client_data =
            br#"{"type":"webauthn.get","challenge":"abc123","origin":"https://app.medbrains.in"}"#;
        verify_client_data(
            client_data,
            "webauthn.get",
            "abc123",
            "https://app.medbrains.in",
        )
        .map_err(|e| format!("client data: {e:?}"))?;

        let mut auth_data = Sha256::digest(b"app.medbrains.in").to_vec();
        auth_data.push(FLAG_UP | FLAG_UV);
        auth_data.extend_from_slice(&7u32.to_be_bytes());
        assert_eq!(
            verify_authenticator_data(&auth_data, "app.medbrains.in", true)
                .map_err(|e| format!("auth data: {e:?}"))?,
            7
        );

        let mut signed = auth_data.clone();
        signed.extend_from_slice(&Sha256::digest(client_data));
        let sig = kp.sign(&rng, &signed).map_err(|e| format!("sign: {e:?}"))?;

        verify_assertion_signature(
            COSE_ALG_ES256,
            &pub_bytes,
            &auth_data,
            client_data,
            sig.as_ref(),
        )
        .map_err(|e| format!("verify sig: {e:?}"))?;

        let mut bad_sig = sig.as_ref().to_vec();
        bad_sig[0] ^= 0xff;
        assert!(
            verify_assertion_signature(
                COSE_ALG_ES256,
                &pub_bytes,
                &auth_data,
                client_data,
                &bad_sig
            )
            .is_err()
        );
        Ok(())
    }

    #[test]
    fn rejects_missing_uv_and_non_https_origin() -> Result<(), String> {
        let mut auth_data = Sha256::digest(b"app.medbrains.in").to_vec();
        auth_data.push(FLAG_UP);
        auth_data.extend_from_slice(&1u32.to_be_bytes());
        assert!(verify_authenticator_data(&auth_data, "app.medbrains.in", true).is_err());
        assert!(origin_and_rp_id(Some("http://app.medbrains.in")).is_err());
        assert_eq!(
            origin_and_rp_id(Some("https://app.medbrains.in"))
                .map_err(|e| format!("https ok: {e:?}"))?,
            (
                "https://app.medbrains.in".to_owned(),
                "app.medbrains.in".to_owned()
            )
        );
        Ok(())
    }

    #[test]
    fn eddsa_verifies_valid_key_and_rejects_weak_point() -> Result<(), String> {
        let rng = SystemRandom::new();
        let pkcs8 = Ed25519KeyPair::generate_pkcs8(&rng).map_err(|e| format!("gen: {e:?}"))?;
        let kp = Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).map_err(|e| format!("load: {e:?}"))?;
        let mut spki = Vec::from(ED25519_SPKI_PREFIX);
        spki.extend_from_slice(kp.public_key().as_ref());
        let pub_bytes =
            extract_spki_public_key(COSE_ALG_EDDSA, &spki).map_err(|e| format!("spki: {e:?}"))?;

        let client_data = br#"{"type":"webauthn.get","challenge":"c1","origin":"https://a.test"}"#;
        let auth_data = Sha256::digest(b"a.test").to_vec();
        let mut signed = auth_data.clone();
        signed.extend_from_slice(&Sha256::digest(client_data));
        let sig = kp.sign(&signed);
        verify_assertion_signature(
            COSE_ALG_EDDSA,
            &pub_bytes,
            &auth_data,
            client_data,
            sig.as_ref(),
        )
        .map_err(|e| format!("verify: {e:?}"))?;

        let mut weak_spki = Vec::from(ED25519_SPKI_PREFIX);
        weak_spki.push(1);
        weak_spki.extend_from_slice(&[0u8; 31]);
        assert!(extract_spki_public_key(COSE_ALG_EDDSA, &weak_spki).is_err());
        Ok(())
    }
}
