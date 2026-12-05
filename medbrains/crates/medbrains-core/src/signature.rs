//! Signatures that say which algorithm made them (post-quantum plan P5, refs #6289).
//!
//! [`verify`] dispatches on the [`SignatureAlg`] a signature carries. An unknown id
//! ([`SignatureAlg::from_id`]) or a known one this build cannot check fails closed.
//! One library, aws-lc-rs. Decision: `docs/decisions/2026-12-03-signature-algorithm-ids.md`.

use aws_lc_rs::signature::{
    ED25519, Ed25519KeyPair, KeyPair, ML_DSA_65, ML_DSA_65_SIGNING, PqdsaKeyPair,
    UnparsedPublicKey, VerificationAlgorithm,
};
use thiserror::Error;

/// The signature algorithms `MedBrains` knows, by the id stored next to each signature.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SignatureAlg {
    /// Ed25519 (RFC 8032). Every signature made before the post-quantum work.
    Ed25519,
    /// ML-DSA-65 (FIPS 204), pure mode, empty context.
    MlDsa65,
    /// RFC 10073 `id-MLDSA65-Ed25519-SHA512`. Known but refused: its ML-DSA half
    /// signs with a context string, which aws-lc-rs 1.18/1.19 does not expose.
    CompositeMlDsa65Ed25519,
}

impl SignatureAlg {
    /// The stable id written to storage and wire formats. Never change one.
    pub const fn id(self) -> &'static str {
        match self {
            Self::Ed25519 => "ed25519",
            Self::MlDsa65 => "ml-dsa-65",
            Self::CompositeMlDsa65Ed25519 => "mldsa65-ed25519-sha512",
        }
    }

    /// The algorithm in words, for a person reading a verify page or a print.
    pub const fn label(self) -> &'static str {
        match self {
            Self::Ed25519 => "Ed25519",
            Self::MlDsa65 => "ML-DSA-65 (post-quantum)",
            Self::CompositeMlDsa65Ed25519 => "ML-DSA-65 + Ed25519 (post-quantum hybrid)",
        }
    }

    /// Parses a stored id, refusing anything this build does not know (fail closed).
    pub fn from_id(id: &str) -> Result<Self, SignatureError> {
        [Self::Ed25519, Self::MlDsa65, Self::CompositeMlDsa65Ed25519]
            .into_iter()
            .find(|alg| alg.id() == id)
            .ok_or_else(|| SignatureError::UnknownAlgorithm(id.to_owned()))
    }
}

/// Why a signature could not be made or checked. Every variant means "not valid".
#[derive(Debug, Error, PartialEq, Eq)]
pub enum SignatureError {
    #[error("unknown signature algorithm {0:?}")]
    UnknownAlgorithm(String),
    #[error("{} signatures cannot be checked by this build", .0.label())]
    Unsupported(SignatureAlg),
    #[error("not a valid key for this algorithm (wrong length, or one byte repeated)")]
    InvalidKey,
    #[error("signing failed")]
    SigningFailed,
    #[error("the signature does not match")]
    Mismatch,
}

/// Signature bytes together with the algorithm that made them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Signature {
    pub alg: SignatureAlg,
    pub bytes: Vec<u8>,
}

impl Signature {
    /// Rebuilds a stored signature from its row's algorithm id; an unknown id is refused.
    pub fn from_stored(alg_id: &str, bytes: Vec<u8>) -> Result<Self, SignatureError> {
        let alg = SignatureAlg::from_id(alg_id)?;
        Ok(Self { alg, bytes })
    }
}

/// Something that holds a private key and signs with one algorithm.
pub trait Signer {
    /// The public key a verifier needs, in the algorithm's raw encoding.
    fn public_key(&self) -> &[u8];
    /// Signs `message`; the result names the algorithm.
    fn sign(&self, message: &[u8]) -> Result<Signature, SignatureError>;
}

/// Refuses a seed that is one byte repeated: a zeroed buffer or a failed read
/// would otherwise load and sign as if it were a key (same rule as
/// `medbrains_crypto::keys`). Length is checked by aws-lc-rs.
fn checked_seed(seed: &[u8]) -> Result<&[u8], SignatureError> {
    let repeated = seed.windows(2).all(|pair| pair[0] == pair[1]);
    if repeated {
        Err(SignatureError::InvalidKey)
    } else {
        Ok(seed)
    }
}

/// An Ed25519 key held in memory.
#[derive(Debug)]
pub struct Ed25519Signer(Ed25519KeyPair);

impl Ed25519Signer {
    /// Loads the key from its 32-byte seed, the form `doctor_signature_credentials` stores.
    pub fn from_seed(seed: &[u8]) -> Result<Self, SignatureError> {
        Ed25519KeyPair::from_seed_unchecked(checked_seed(seed)?)
            .map(Self)
            .map_err(|_| SignatureError::InvalidKey)
    }
}

impl Signer for Ed25519Signer {
    /// The 32-byte public key.
    fn public_key(&self) -> &[u8] {
        self.0.public_key().as_ref()
    }

    /// Deterministic Ed25519 (RFC 8032); cannot fail once the key loaded.
    fn sign(&self, message: &[u8]) -> Result<Signature, SignatureError> {
        Ok(Signature {
            alg: SignatureAlg::Ed25519,
            bytes: self.0.sign(message).as_ref().to_vec(),
        })
    }
}

/// An ML-DSA-65 key held in memory.
#[derive(Debug)]
pub struct MlDsa65Signer(PqdsaKeyPair);

impl MlDsa65Signer {
    /// Expands the key from its 32-byte FIPS 204 seed (`ξ`).
    pub fn from_seed(seed: &[u8]) -> Result<Self, SignatureError> {
        PqdsaKeyPair::from_seed(&ML_DSA_65_SIGNING, checked_seed(seed)?)
            .map(Self)
            .map_err(|_| SignatureError::InvalidKey)
    }
}

impl Signer for MlDsa65Signer {
    /// The 1,952-byte public key.
    fn public_key(&self) -> &[u8] {
        self.0.public_key().as_ref()
    }

    /// Hedged (randomised) ML-DSA-65 with an empty context, 3,309 bytes.
    fn sign(&self, message: &[u8]) -> Result<Signature, SignatureError> {
        let mut bytes = vec![0; ML_DSA_65_SIGNING.signature_len()];
        let alg = SignatureAlg::MlDsa65;
        self.0
            .sign(message, &mut bytes)
            .map_err(|_| SignatureError::SigningFailed)?;
        Ok(Signature { alg, bytes })
    }
}

/// Checks `signature` over `message` with the algorithm the signature names.
/// `Ok(())` is the only "valid" answer; a known id this build cannot check is `Unsupported`.
pub fn verify(
    signature: &Signature,
    public_key: &[u8],
    message: &[u8],
) -> Result<(), SignatureError> {
    let algorithm: &'static dyn VerificationAlgorithm = match signature.alg {
        SignatureAlg::Ed25519 => &ED25519,
        SignatureAlg::MlDsa65 => &ML_DSA_65,
        alg @ SignatureAlg::CompositeMlDsa65Ed25519 => {
            return Err(SignatureError::Unsupported(alg));
        }
    };
    UnparsedPublicKey::new(algorithm, public_key)
        .verify(message, &signature.bytes)
        .map_err(|_| SignatureError::Mismatch)
}

#[cfg(test)]
#[path = "signature_tests.rs"]
mod tests;
