//! Key derivation, authenticated record encryption, and blind-index hashing for the local vault.

use argon2::Argon2;
use hkdf::Hkdf;
use hmac::{Hmac, KeyInit, Mac};
use rand::Rng;
use serde::{Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::VaultError;

type HmacSha256 = Hmac<Sha256>;

/// Length of the per-vault Argon2id salt in bytes.
pub const SALT_LEN: usize = 16;

/// Domain-separated symmetric keys held only in zeroizing memory while the vault is unlocked.
pub struct VaultKeys {
    data_key: Zeroizing<[u8; 32]>,
    index_key: Zeroizing<[u8; 32]>,
}

impl std::fmt::Debug for VaultKeys {
    /// Never prints key material in debug logs.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("VaultKeys([REDACTED])")
    }
}

impl VaultKeys {
    /// Generates a fresh CSPRNG salt for a newly paired desktop vault.
    pub fn random_salt() -> [u8; SALT_LEN] {
        let mut salt = [0u8; SALT_LEN];
        rand::rng().fill_bytes(&mut salt);
        salt
    }

    /// Derives separate AEAD and blind-index subkeys from the OS-keystore `device_secret`
    /// combined with the staff member's `pin` (or session secret) using Argon2id + HKDF-SHA256.
    pub fn derive(device_secret: &[u8], pin: &str, salt: &[u8]) -> Result<Self, VaultError> {
        if device_secret.len() < 16 {
            return Err(VaultError::InvalidCredentials);
        }
        let mut ikm = Zeroizing::new(Vec::with_capacity(device_secret.len() + 1 + pin.len()));
        ikm.extend_from_slice(device_secret);
        ikm.push(0x1f);
        ikm.extend_from_slice(pin.as_bytes());
        let mut master = Zeroizing::new([0u8; 32]);
        Argon2::default()
            .hash_password_into(&ikm, salt, &mut *master)
            .map_err(|_| VaultError::Crypto)?;
        let hk = Hkdf::<Sha256>::new(Some(salt), &*master);
        let (mut data_key, mut index_key) = (Zeroizing::new([0u8; 32]), Zeroizing::new([0u8; 32]));
        hk.expand(b"medbrains:desktop-vault:data:v1", &mut *data_key)
            .map_err(|_| VaultError::Crypto)?;
        hk.expand(b"medbrains:desktop-vault:index:v1", &mut *index_key)
            .map_err(|_| VaultError::Crypto)?;
        Ok(Self {
            data_key,
            index_key,
        })
    }

    /// Encrypts `value` as JSON with AES-256-GCM bound to `context` as AAD.
    pub fn seal_json<T: Serialize>(&self, context: &str, value: &T) -> Result<Vec<u8>, VaultError> {
        let plaintext = Zeroizing::new(serde_json::to_vec(value).map_err(|_| VaultError::Codec)?);
        medbrains_crypto::aead::encrypt_bytes(&*self.data_key, context.as_bytes(), &plaintext)
            .map_err(|_| VaultError::Crypto)
    }

    /// Decrypts and verifies an AEAD-sealed JSON payload against `context`.
    pub fn open_json<T: DeserializeOwned>(
        &self,
        context: &str,
        ciphertext: &[u8],
    ) -> Result<T, VaultError> {
        let plaintext = Zeroizing::new(
            medbrains_crypto::aead::decrypt_bytes(&*self.data_key, context.as_bytes(), ciphertext)
                .map_err(|_| VaultError::Crypto)?,
        );
        serde_json::from_slice(&plaintext).map_err(|_| VaultError::Codec)
    }

    /// Computes a deterministic keyed HMAC-SHA256 blind index for exact offline lookup
    /// (UHID or phone digits) without storing plaintext identifiers in SQLite.
    pub fn blind_index(&self, domain: &str, raw: &str) -> String {
        let normalized = normalize_token(domain, raw);
        let Ok(mut mac) = HmacSha256::new_from_slice(&*self.index_key) else {
            return String::new();
        };
        mac.update(domain.as_bytes());
        mac.update(&[0u8]);
        mac.update(normalized.as_bytes());
        encode_hex(&mac.finalize().into_bytes())
    }
}

/// Computes the tamper-evident SHA-256 chain hash for an encrypted offline audit row.
pub fn chain_hash(prev_hash: &str, ciphertext: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(prev_hash.as_bytes());
    hasher.update([0u8]);
    hasher.update(ciphertext);
    encode_hex(&hasher.finalize())
}

/// Normalizes a lookup token so phone formatting or UHID casing still hits the blind index.
fn normalize_token(domain: &str, raw: &str) -> String {
    if domain == "phone" {
        raw.chars().filter(char::is_ascii_digit).collect()
    } else {
        raw.trim().to_ascii_uppercase()
    }
}

/// Encodes bytes as lowercase hexadecimal without pulling an extra crate.
fn encode_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}
