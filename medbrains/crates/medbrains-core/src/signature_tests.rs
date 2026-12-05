//! Known-answer tests: RFC 8032 for Ed25519; NIST ACVP and RFC 10073 for ML-DSA-65.
//! Fixture provenance is in `tests/data/mldsa65_kat.json` (`_source`).

use super::{
    Ed25519Signer, MlDsa65Signer, Signature, SignatureAlg, SignatureError, Signer, verify,
};
use serde_json::Value;

type TestResult = Result<(), Box<dyn std::error::Error>>;

/// A test seed: 32 distinct-enough bytes, never a real key.
const SEED: [u8; 32] = *b"medbrains-test-seed-not-a-key-01";

const KAT: &str = include_str!("../tests/data/mldsa65_kat.json");

/// Decodes the hex field `key` of a fixture object.
fn field(case: &Value, key: &str) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let text = case[key]
        .as_str()
        .ok_or_else(|| format!("fixture has no {key}"))?;
    Ok(hex::decode(text)?)
}

/// RFC 8032 §7.1 tests 1 and 2: (seed, public key, message, signature).
const ED25519_RFC8032: [(&str, &str, &str, &str); 2] = [
    (
        "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
        "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
        "",
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
    ),
    (
        "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
        "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
        "72",
        "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
    ),
];

#[test]
fn ed25519_matches_rfc8032() -> TestResult {
    for (seed, public, message, expected) in ED25519_RFC8032 {
        let signer = Ed25519Signer::from_seed(&hex::decode(seed)?)?;
        assert_eq!(hex::encode(signer.public_key()), public);
        let signature = signer.sign(&hex::decode(message)?)?;
        assert_eq!(hex::encode(&signature.bytes), expected);
        verify(&signature, signer.public_key(), &hex::decode(message)?)?;
    }
    Ok(())
}

#[test]
fn mldsa65_keygen_matches_acvp() -> TestResult {
    let kat: Value = serde_json::from_str(KAT)?;
    let cases = kat["mldsa65_keygen"].as_array().ok_or("no keygen cases")?;
    assert_eq!(cases.len(), 2);
    for case in cases {
        let signer = MlDsa65Signer::from_seed(&field(case, "seed")?)?;
        assert_eq!(signer.public_key(), field(case, "pk")?.as_slice());
    }
    Ok(())
}

#[test]
fn mldsa65_verifies_rfc10073_vector_and_refuses_a_tampered_one() -> TestResult {
    let kat: Value = serde_json::from_str(KAT)?;
    let case = &kat["mldsa65_rfc10073"];
    let signer = MlDsa65Signer::from_seed(&field(case, "seed")?)?;
    assert_eq!(signer.public_key(), field(case, "pk")?.as_slice());
    let mut signature = Signature {
        alg: SignatureAlg::MlDsa65,
        bytes: field(case, "signature")?,
    };
    let message = field(case, "message")?;
    verify(&signature, signer.public_key(), &message)?;
    signature.bytes[100] ^= 1;
    assert_eq!(
        verify(&signature, signer.public_key(), &message),
        Err(SignatureError::Mismatch)
    );
    Ok(())
}

#[test]
fn mldsa65_refuses_acvp_modified_signature() -> TestResult {
    let kat: Value = serde_json::from_str(KAT)?;
    let case = &kat["mldsa65_sigver_reject"];
    let signature = Signature {
        alg: SignatureAlg::MlDsa65,
        bytes: field(case, "signature")?,
    };
    let result = verify(&signature, &field(case, "pk")?, &field(case, "message")?);
    assert_eq!(result, Err(SignatureError::Mismatch));
    Ok(())
}

#[test]
fn mldsa65_round_trip_and_wrong_message() -> TestResult {
    let signer = MlDsa65Signer::from_seed(&SEED)?;
    let signature = signer.sign(b"discharge summary v1")?;
    assert_eq!(signature.alg, SignatureAlg::MlDsa65);
    assert_eq!(signature.bytes.len(), 3309);
    verify(&signature, signer.public_key(), b"discharge summary v1")?;
    assert_eq!(
        verify(&signature, signer.public_key(), b"discharge summary v2"),
        Err(SignatureError::Mismatch)
    );
    Ok(())
}

#[test]
fn unknown_ids_are_refused_and_known_ids_round_trip() {
    for alg in [
        SignatureAlg::Ed25519,
        SignatureAlg::MlDsa65,
        SignatureAlg::CompositeMlDsa65Ed25519,
    ] {
        assert_eq!(SignatureAlg::from_id(alg.id()), Ok(alg));
    }
    for id in ["", "ED25519", "ed25519 ", "rsa", "ml-dsa-87"] {
        assert_eq!(
            SignatureAlg::from_id(id),
            Err(SignatureError::UnknownAlgorithm(id.to_owned()))
        );
    }
}

#[test]
fn composite_is_refused_until_it_can_be_checked() {
    let signature = Signature {
        alg: SignatureAlg::CompositeMlDsa65Ed25519,
        bytes: vec![0; 3373],
    };
    assert_eq!(
        verify(&signature, &[0; 1984], b"m"),
        Err(SignatureError::Unsupported(
            SignatureAlg::CompositeMlDsa65Ed25519
        ))
    );
}

#[test]
fn a_repeated_byte_seed_is_not_a_key() {
    for seed in [[0; 32], [0xff; 32]] {
        assert_eq!(
            Ed25519Signer::from_seed(&seed).err(),
            Some(SignatureError::InvalidKey)
        );
        assert_eq!(
            MlDsa65Signer::from_seed(&seed).err(),
            Some(SignatureError::InvalidKey)
        );
    }
    assert_eq!(
        Ed25519Signer::from_seed(&SEED[..31]).err(),
        Some(SignatureError::InvalidKey)
    );
}
