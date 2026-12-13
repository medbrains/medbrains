#![cfg(test)]
#![allow(clippy::cast_possible_wrap)]
//! Container, `AES-256-GCM` AEAD, SHA-256 Merkle root, O(1) seek, and zero-recompression RWE tests.

use crate::{
    MbzError, MbzSecurity, decode_chunk_at_i16, decode_volume_async, decode_volume_i16,
    encode_volume_async, encode_volume_i16, extract_metadata, parse_header, replace_metadata,
};

/// Build a synthetic multi-slice CT volume with `-3024` gantry border for container tests.
fn sample_volume(w: usize, h: usize, z: usize) -> Vec<Vec<i16>> {
    let (cx, cy, r2) = ((w / 2) as i32, (h / 2) as i32, ((w / 2 - 4) as i32).pow(2));
    (0..z)
        .map(|sz| {
            let mut slice = vec![-3024i16; w * h];
            for y in 0..h {
                for x in 0..w {
                    let (dx, dy) = (x as i32 - cx, y as i32 - cy);
                    if dx * dx + dy * dy <= r2 {
                        slice[y * w + x] = (30 + (dx / 2) + (dy / 3) + (sz as i32 * 4)) as i16;
                    }
                }
            }
            slice
        })
        .collect()
}

/// Construct a deterministic test `MbzSecurity` key and tenant/study AAD context.
fn test_sec(tenant: &str, study: &str) -> MbzSecurity {
    MbzSecurity {
        key: [0x42u8; 32],
        tenant_id: tenant.to_owned(),
        study_id: study.to_owned(),
    }
}

/// Verify plaintext `.mbz` archive round-trip, header fields, and SHA-256 Merkle verification.
#[test]
fn plaintext_volume_round_trip_and_merkle_verification() -> Result<(), MbzError> {
    let (w, h, z) = (48, 48, 10);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let meta = br#"{"modality":"CT","patient":"PHI-TEST-001"}"#;
    let archive = encode_volume_i16(&refs, w, h, 4, 0, meta, None)?;
    let hdr = parse_header(&archive)?;
    assert!(!hdr.encrypted);
    assert_eq!(
        (hdr.width, hdr.height, hdr.depth, hdr.num_chunks),
        (48, 48, 10, 3)
    );
    assert_eq!(extract_metadata(&archive)?, meta);
    let (dec_hdr, vol) = decode_volume_i16(&archive, None, w * h * z)?;
    assert_eq!(dec_hdr.merkle_root, hdr.merkle_root);
    assert_eq!(vol, slices.iter().flatten().copied().collect::<Vec<_>>());
    Ok(())
}

/// Verify `aws-lc-rs` `AES-256-GCM` encrypted `.mbz` archive round-trips bit-exactly and resists tampering.
#[test]
fn encrypted_volume_round_trip_and_tamper_rejection() -> Result<(), MbzError> {
    let (w, h, z) = (48, 48, 9);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let sec = test_sec("tenant-hospital-a", "study-ct-991");
    let archive = encode_volume_i16(&refs, w, h, 4, 0, b"{}", Some(&sec))?;

    let (hdr, vol) = decode_volume_i16(&archive, Some(&sec), w * h * z)?;
    assert!(hdr.encrypted);
    assert_eq!(vol, slices.iter().flatten().copied().collect::<Vec<_>>());
    assert_eq!(
        decode_volume_i16(&archive, None, w * h * z),
        Err(MbzError::AuthFailed("decryption key required"))
    );
    let wrong_tenant = test_sec("tenant-hospital-b", "study-ct-991");
    assert_eq!(
        decode_volume_i16(&archive, Some(&wrong_tenant), w * h * z),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );
    let wrong_study = test_sec("tenant-hospital-a", "study-ct-other");
    assert_eq!(
        decode_volume_i16(&archive, Some(&wrong_study), w * h * z),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );
    let mut tampered = archive;
    tampered[64 + (hdr.num_chunks as usize) * 16 + 20] ^= 0x01;
    assert_eq!(
        decode_volume_i16(&tampered, Some(&sec), w * h * z),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );
    Ok(())
}

/// Verify O(1) random-access chunk seek decodes only the requested slice group bit-exactly.
#[test]
fn random_access_decode_chunk_at_seeks_in_o1() -> Result<(), MbzError> {
    let (w, h, z) = (32, 32, 12);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let sec = test_sec("tenant-seek", "study-seek");
    let archive = encode_volume_i16(&refs, w, h, 4, 0, b"meta", Some(&sec))?;
    let chunk2 = decode_chunk_at_i16(&archive, 2, Some(&sec), w * h * 4)?;
    let expected: Vec<i16> = slices[8..12].iter().flatten().copied().collect();
    assert_eq!(chunk2, expected);
    assert_eq!(
        decode_chunk_at_i16(&archive, 3, Some(&sec), w * h * 4),
        Err(MbzError::CorruptStream("chunk index out of bounds"))
    );
    Ok(())
}

/// Verify zero-recompression RWE `replace_metadata` swaps PHI without touching chunks or Merkle root.
#[test]
fn replace_metadata_swaps_phi_without_touching_voxels_or_merkle_root() -> Result<(), MbzError> {
    let (w, h, z) = (32, 32, 6);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let sec = test_sec("tenant-rwe", "study-rwe-1");
    let orig = encode_volume_i16(&refs, w, h, 3, 0, br#"{"patient":"PHI"}"#, Some(&sec))?;
    let orig_hdr = parse_header(&orig)?;
    let rwe_meta = br#"{"omop_cohort":"ct-thorax-v1","deidentified":true}"#;
    let scrubbed = replace_metadata(&orig, rwe_meta)?;
    let scrubbed_hdr = parse_header(&scrubbed)?;
    assert_eq!(scrubbed_hdr.merkle_root, orig_hdr.merkle_root);
    assert_eq!(
        &scrubbed[..orig_hdr.meta_offset as usize],
        &orig[..orig_hdr.meta_offset as usize]
    );
    assert_eq!(extract_metadata(&scrubbed)?, rwe_meta);
    let (_, vol) = decode_volume_i16(&scrubbed, Some(&sec), w * h * z)?;
    assert_eq!(vol, slices.iter().flatten().copied().collect::<Vec<_>>());
    Ok(())
}

/// Verify plaintext Merkle root tampering is caught even when encryption is off.
#[test]
fn detects_plaintext_merkle_root_tampering() -> Result<(), MbzError> {
    let (w, h, z) = (32, 32, 4);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let mut archive = encode_volume_i16(&refs, w, h, 2, 0, b"{}", None)?;
    archive[32] ^= 0x80; // Flip one bit in the stored Merkle root.
    assert_eq!(
        decode_volume_i16(&archive, None, w * h * z),
        Err(MbzError::AuthFailed("merkle root mismatch"))
    );
    Ok(())
}

/// Verify Tokio async volume encode/decode wrappers run cleanly on the blocking pool.
#[tokio::test]
async fn tokio_async_volume_round_trip_with_aead() -> Result<(), MbzError> {
    let (w, h, z) = (32, 32, 8);
    let slices = sample_volume(w, h, z);
    let expected: Vec<i16> = slices.iter().flatten().copied().collect();
    let sec = test_sec("tenant-async", "study-async");

    let archive = encode_volume_async(
        slices,
        w,
        h,
        4,
        2,
        b"{\"async\":true}".to_vec(),
        Some(sec.clone()),
    )
    .await?;
    let (hdr, vol) = decode_volume_async(archive, Some(sec), w * h * z).await?;
    assert_eq!(hdr.max_error, 2);
    assert_eq!(vol.len(), expected.len());
    for (&o, &r) in expected.iter().zip(vol.iter()) {
        assert!((i32::from(o) - i32::from(r)).abs() <= 2);
    }
    Ok(())
}

/// Verify anti-decompression-bomb voxel caps and invalid header magic are rejected before allocation.
#[test]
fn rejects_bad_magic_truncated_header_and_voxel_bomb() -> Result<(), MbzError> {
    assert_eq!(
        parse_header(&[0u8; 16]),
        Err(MbzError::CorruptStream("truncated mbz header"))
    );
    let mut bad_magic = vec![0u8; 68];
    bad_magic[0..4].copy_from_slice(b"NOPE");
    assert_eq!(
        parse_header(&bad_magic),
        Err(MbzError::CorruptStream("invalid mbz magic"))
    );

    let (w, h, z) = (32, 32, 4);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let archive = encode_volume_i16(&refs, w, h, 2, 0, b"{}", None)?;
    assert_eq!(
        decode_volume_i16(&archive, None, 100),
        Err(MbzError::LimitExceeded("volume exceeds safety limit"))
    );
    assert_eq!(
        replace_metadata(&bad_magic, b"{}"),
        Err(MbzError::CorruptStream("invalid mbz magic"))
    );
    Ok(())
}

/// Verify swapping chunk index entries in an encrypted archive fails AEAD chunk-index AAD verification.
#[test]
fn rejects_chunk_reordering_swap_attack() -> Result<(), MbzError> {
    let (w, h, z) = (32, 32, 8);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let sec = test_sec("tenant-order", "study-order");
    let mut archive = encode_volume_i16(&refs, w, h, 4, 0, b"{}", Some(&sec))?;

    // Swap chunk index entries 0 (bytes 64..80) and 1 (bytes 80..96).
    let (e0, e1) = (archive[64..80].to_vec(), archive[80..96].to_vec());
    archive[64..80].copy_from_slice(&e1);
    archive[80..96].copy_from_slice(&e0);
    assert_eq!(
        decode_volume_i16(&archive, Some(&sec), w * h * z),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );
    Ok(())
}

/// Verify wrong 256-bit key fails authentication on both full decode and O(1) random-access seek.
#[test]
fn rejects_wrong_key_on_volume_and_random_access_seek() -> Result<(), MbzError> {
    let (w, h, z) = (32, 32, 4);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let sec = test_sec("tenant-key", "study-key");
    let archive = encode_volume_i16(&refs, w, h, 2, 0, b"{}", Some(&sec))?;

    let mut wrong_key = sec;
    wrong_key.key[0] ^= 0xFF;
    assert_eq!(
        decode_chunk_at_i16(&archive, 0, Some(&wrong_key), w * h * 2),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );
    assert_eq!(
        decode_volume_i16(&archive, Some(&wrong_key), w * h * z),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );
    Ok(())
}

/// Verify empty volumes and zero dimensions are rejected cleanly on encode.
#[test]
fn rejects_empty_volume_and_zero_dimensions_on_encode() {
    assert_eq!(
        encode_volume_i16(&[], 32, 32, 4, 0, b"{}", None),
        Err(MbzError::CorruptStream("empty volume or zero dimensions"))
    );
    assert_eq!(
        encode_volume_i16(&[&[0i16; 4]], 0, 4, 4, 0, b"{}", None),
        Err(MbzError::CorruptStream("empty volume or zero dimensions"))
    );
}

/// Verify odd chunk counts (5 chunks) balance Merkle tree levels and reject truncated metadata.
#[test]
fn odd_chunk_count_merkle_tree_and_truncated_metadata_check() -> Result<(), MbzError> {
    let (w, h, z) = (16, 16, 5);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let archive = encode_volume_i16(&refs, w, h, 1, 0, b"{\"slices\":5}", None)?;
    let (hdr, vol) = decode_volume_i16(&archive, None, w * h * z)?;
    assert_eq!(hdr.num_chunks, 5);
    assert_eq!(vol, slices.iter().flatten().copied().collect::<Vec<_>>());

    // Truncating trailing metadata bytes must fail extract_metadata cleanly.
    let truncated = &archive[..archive.len() - 3];
    assert_eq!(
        extract_metadata(truncated),
        Err(MbzError::CorruptStream("truncated metadata"))
    );
    let empty_meta = encode_volume_i16(&refs, w, h, 2, 0, b"", None)?;
    assert_eq!(extract_metadata(&empty_meta)?, b"");
    Ok(())
}

/// Verify truncated encrypted chunk payload fails closed before attempting AEAD decryption.
#[test]
fn rejects_truncated_aead_chunk_payload() -> Result<(), MbzError> {
    let (w, h, z) = (16, 16, 2);
    let slices = sample_volume(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let sec = test_sec("tenant-trunc", "study-trunc");
    let mut archive = encode_volume_i16(&refs, w, h, 2, 0, b"{}", Some(&sec))?;

    // Shrink chunk 0's recorded length in the index (bytes 72..76) below 28 bytes (nonce+tag).
    archive[72..76].copy_from_slice(&10u32.to_le_bytes());
    assert_eq!(
        decode_chunk_at_i16(&archive, 0, Some(&sec), w * h * z),
        Err(MbzError::AuthFailed("truncated aead chunk"))
    );
    Ok(())
}

/// Verify zero-dimension or invalid-chunk headers fail `parse_header` cleanly before decoding.
#[test]
fn rejects_corrupt_header_counts_and_meta_offset() {
    let mut raw = vec![0u8; 68];
    raw[0..4].copy_from_slice(b"MBZ\x01");
    raw[6..8].copy_from_slice(&1u16.to_le_bytes());
    raw[8..12].copy_from_slice(&8u32.to_le_bytes());
    raw[12..16].copy_from_slice(&8u32.to_le_bytes());
    raw[16..20].copy_from_slice(&1u32.to_le_bytes());
    // num_chunks == 0 and meta_offset inside index must both fail cleanly.
    assert_eq!(
        parse_header(&raw),
        Err(MbzError::CorruptStream(
            "invalid chunk index or meta offset"
        ))
    );
    raw[20..24].copy_from_slice(&1u32.to_le_bytes());
    raw[24..32].copy_from_slice(&64u64.to_le_bytes());
    assert_eq!(
        parse_header(&raw),
        Err(MbzError::CorruptStream(
            "invalid chunk index or meta offset"
        ))
    );
}
