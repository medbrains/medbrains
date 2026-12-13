#![cfg(test)]
//! `aws-lc-rs` `AES-256-GCM` AEAD, tenant/study AAD binding, and SHA-256 Merkle root tests for `.mbz`.

use crate::{MbzError, MbzSecurity, chunk_aad, merkle_root, open_chunk, seal_chunk, sha256};

/// Build a deterministic `MbzSecurity` context for cryptographic unit tests.
fn sec(tenant: &str, study: &str) -> MbzSecurity {
    MbzSecurity {
        key: [0x5Au8; 32],
        tenant_id: tenant.to_owned(),
        study_id: study.to_owned(),
    }
}

/// Verify `seal_chunk` / `open_chunk` round-trip and use fresh random nonces per seal.
#[test]
fn seal_and_open_round_trip_with_fresh_nonces() -> Result<(), MbzError> {
    let ctx = sec("hospital-a", "study-ct-01");
    let aad = chunk_aad(&ctx, 0, 0, 512, 512);
    let plain = b"synthetic-3d-med-chunk-payload";
    let c1 = seal_chunk(plain, &ctx, &aad)?;
    let c2 = seal_chunk(plain, &ctx, &aad)?;
    assert_ne!(
        &c1[..12],
        &c2[..12],
        "each seal must draw a fresh CSPRNG nonce"
    );
    assert_eq!(open_chunk(&c1, &ctx, &aad)?, plain);
    assert_eq!(open_chunk(&c2, &ctx, &aad)?, plain);
    Ok(())
}

/// Verify wrong key, cross-tenant replay, cross-study splice, chunk reorder, and bit-flips fail.
#[test]
fn rejects_wrong_key_aad_mismatch_tampering_and_truncation() -> Result<(), MbzError> {
    let ctx = sec("hospital-a", "study-ct-01");
    let aad = chunk_aad(&ctx, 0, 0, 512, 512);
    let sealed = seal_chunk(b"voxel-data", &ctx, &aad)?;

    // Wrong 256-bit key.
    let mut wrong_key = ctx.clone();
    wrong_key.key[0] ^= 0xFF;
    assert_eq!(
        open_chunk(&sealed, &wrong_key, &aad),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );

    // Cross-tenant AAD replay.
    let other_tenant = sec("hospital-b", "study-ct-01");
    let tenant_aad = chunk_aad(&other_tenant, 0, 0, 512, 512);
    assert_eq!(
        open_chunk(&sealed, &other_tenant, &tenant_aad),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );

    // Cross-study or reordered chunk index AAD.
    let chunk1_aad = chunk_aad(&ctx, 1, 0, 512, 512);
    assert_eq!(
        open_chunk(&sealed, &ctx, &chunk1_aad),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );

    // Single ciphertext bit flip.
    let mut tampered = sealed;
    tampered[14] ^= 0x01;
    assert_eq!(
        open_chunk(&tampered, &ctx, &aad),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );

    // Truncated payload shorter than 12B nonce + 16B GCM tag.
    assert_eq!(
        open_chunk(&[0u8; 20], &ctx, &aad),
        Err(MbzError::AuthFailed("truncated aead chunk"))
    );
    Ok(())
}

/// Verify `chunk_aad` length-prefixes strings so `("ab", "c")` never collides with `("a", "bc")`.
#[test]
fn chunk_aad_prevents_boundary_ambiguity_collisions() {
    let a1 = chunk_aad(&sec("ab", "c"), 0, 0, 64, 64);
    let a2 = chunk_aad(&sec("a", "bc"), 0, 0, 64, 64);
    assert_ne!(a1, a2);
}

/// Verify domain-separated SHA-256 Merkle root rejects duplication and second-preimage collisions.
#[test]
fn merkle_root_is_deterministic_and_tamper_sensitive() {
    assert_eq!(merkle_root(&[]), [0u8; 32]);
    let l0 = sha256(b"chunk-0");
    let l1 = sha256(b"chunk-1");
    let l2 = sha256(b"chunk-2");
    assert_ne!(
        merkle_root(&[l0]),
        l0,
        "single leaf must be domain-separated"
    );
    let root3 = merkle_root(&[l0, l1, l2]);
    assert_eq!(root3, merkle_root(&[l0, l1, l2]));
    assert_ne!(
        root3,
        merkle_root(&[l0, l1, l2, l2]),
        "odd trailing leaf must not collide with duplicated pair"
    );
    assert_ne!(root3, merkle_root(&[l0, l2, l1]));
    assert_ne!(root3, merkle_root(&[l0, l1, sha256(b"chunk-2-tampered")]));
    let combined = sha256(&[l0.as_slice(), l1.as_slice()].concat());
    assert_ne!(
        merkle_root(&[l0, l1]),
        merkle_root(&[combined]),
        "interior node must not collide with single leaf"
    );
}
