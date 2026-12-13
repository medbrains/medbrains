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

/// Flatten 2D slices into a contiguous voxel buffer.
fn flat(slices: &[Vec<i16>]) -> Vec<i16> {
    slices.iter().flatten().copied().collect()
}

/// Encode a synthetic `(w, h, z)` CT volume into a `.mbz` archive and return `(slices, archive)`.
fn encode_ct(
    dims: (usize, usize, usize),
    chunk_slices: u16,
    meta: &[u8],
    sec: Option<&MbzSecurity>,
) -> Result<(Vec<Vec<i16>>, Vec<u8>), MbzError> {
    let slices = sample_volume(dims.0, dims.1, dims.2);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let archive = encode_volume_i16(&refs, dims.0, dims.1, chunk_slices, 0, meta, sec)?;
    Ok((slices, archive))
}

/// Verify plaintext `.mbz` archive round-trip, header fields, and SHA-256 Merkle verification.
#[test]
fn plaintext_volume_round_trip_and_merkle_verification() -> Result<(), MbzError> {
    let meta = br#"{"modality":"CT","patient":"PHI-TEST-001"}"#;
    let (slices, mut archive) = encode_ct((48, 48, 10), 4, meta, None)?;
    let hdr = parse_header(&archive)?;
    assert!(!hdr.encrypted);
    assert_eq!(
        (hdr.width, hdr.height, hdr.depth, hdr.num_chunks),
        (48, 48, 10, 3)
    );
    assert_eq!(extract_metadata(&archive)?, meta);
    let (dec_hdr, vol) = decode_volume_i16(&archive, None, 48 * 48 * 10)?;
    assert_eq!((dec_hdr.merkle_root, vol), (hdr.merkle_root, flat(&slices)));
    archive[32] ^= 0x80;
    assert_eq!(
        decode_volume_i16(&archive, None, 48 * 48 * 10),
        Err(MbzError::AuthFailed("merkle root mismatch"))
    );
    Ok(())
}

/// Verify `aws-lc-rs` `AES-256-GCM` encrypted `.mbz` archive round-trips bit-exactly and resists tampering.
#[test]
fn encrypted_volume_round_trip_and_tamper_rejection() -> Result<(), MbzError> {
    let sec = test_sec("tenant-hospital-a", "study-ct-991");
    let (slices, mut archive) = encode_ct((48, 48, 9), 4, b"{}", Some(&sec))?;
    let (hdr, vol) = decode_volume_i16(&archive, Some(&sec), 48 * 48 * 9)?;
    assert!(hdr.encrypted && vol == flat(&slices));
    let mismatch = Err(MbzError::AuthFailed("aead tag or aad mismatch"));
    assert_eq!(
        decode_volume_i16(&archive, None, 48 * 48 * 9),
        Err(MbzError::AuthFailed("decryption key required"))
    );
    assert_eq!(
        decode_volume_i16(
            &archive,
            Some(&test_sec("tenant-hospital-b", "study-ct-991")),
            48 * 48 * 9
        ),
        mismatch
    );
    assert_eq!(
        decode_volume_i16(
            &archive,
            Some(&test_sec("tenant-hospital-a", "study-ct-other")),
            48 * 48 * 9
        ),
        mismatch
    );
    archive[64 + (hdr.num_chunks as usize) * 16 + 20] ^= 0x01;
    assert_eq!(
        decode_volume_i16(&archive, Some(&sec), 48 * 48 * 9),
        mismatch
    );
    Ok(())
}

/// Verify O(1) random-access chunk seek decodes only the requested slice group bit-exactly.
#[test]
fn random_access_decode_chunk_at_seeks_in_o1() -> Result<(), MbzError> {
    let sec = test_sec("tenant-seek", "study-seek");
    let (slices, archive) = encode_ct((32, 32, 12), 4, b"meta", Some(&sec))?;
    assert_eq!(
        decode_chunk_at_i16(&archive, 2, Some(&sec), 32 * 32 * 4)?,
        flat(&slices[8..12])
    );
    assert_eq!(
        decode_chunk_at_i16(&archive, 3, Some(&sec), 32 * 32 * 4),
        Err(MbzError::CorruptStream("chunk index out of bounds"))
    );
    Ok(())
}

/// Verify zero-recompression RWE `replace_metadata` swaps PHI without touching chunks or Merkle root.
#[test]
fn replace_metadata_swaps_phi_without_touching_voxels_or_merkle_root() -> Result<(), MbzError> {
    let sec = test_sec("tenant-rwe", "study-rwe-1");
    let (slices, orig) = encode_ct((32, 32, 6), 3, br#"{"patient":"PHI"}"#, Some(&sec))?;
    let orig_hdr = parse_header(&orig)?;
    let rwe_meta = br#"{"omop_cohort":"ct-thorax-v1","deidentified":true}"#;
    let scrubbed = replace_metadata(&orig, rwe_meta)?;
    assert_eq!(parse_header(&scrubbed)?.merkle_root, orig_hdr.merkle_root);
    assert_eq!(
        &scrubbed[..orig_hdr.meta_offset as usize],
        &orig[..orig_hdr.meta_offset as usize]
    );
    assert_eq!(extract_metadata(&scrubbed)?, rwe_meta);
    assert_eq!(
        decode_volume_i16(&scrubbed, Some(&sec), 32 * 32 * 6)?.1,
        flat(&slices)
    );
    Ok(())
}

/// Verify Tokio async volume encode/decode wrappers run cleanly on the blocking pool.
#[tokio::test]
async fn tokio_async_volume_round_trip_with_aead() -> Result<(), MbzError> {
    let slices = sample_volume(32, 32, 8);
    let expected = flat(&slices);
    let sec = test_sec("tenant-async", "study-async");
    let meta = b"{\"async\":true}".to_vec();
    let archive = encode_volume_async(slices, 32, 32, 4, 2, meta, Some(sec.clone())).await?;
    let (hdr, vol) = decode_volume_async(archive, Some(sec), 32 * 32 * 8).await?;
    assert_eq!((hdr.max_error, vol.len()), (2, expected.len()));
    assert!(
        expected
            .iter()
            .zip(&vol)
            .all(|(&o, &r)| (i32::from(o) - i32::from(r)).abs() <= 2)
    );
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
    let (_, archive) = encode_ct((32, 32, 4), 2, b"{}", None)?;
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
    let sec = test_sec("tenant-order", "study-order");
    let (_, mut archive) = encode_ct((32, 32, 8), 4, b"{}", Some(&sec))?;
    let (e0, e1) = (archive[64..80].to_vec(), archive[80..96].to_vec());
    archive[64..80].copy_from_slice(&e1);
    archive[80..96].copy_from_slice(&e0);
    assert_eq!(
        decode_chunk_at_i16(&archive, 0, Some(&sec), 32 * 32 * 4),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );
    assert_eq!(
        decode_volume_i16(&archive, Some(&sec), 32 * 32 * 8),
        Err(MbzError::CorruptStream("non-contiguous chunks or slack"))
    );
    Ok(())
}

/// Verify wrong 256-bit key and truncated AEAD payload fail closed on full decode and O(1) seek.
#[test]
fn rejects_wrong_key_and_truncated_aead_payload() -> Result<(), MbzError> {
    let mut sec = test_sec("tenant-key", "study-key");
    let (_, mut archive) = encode_ct((32, 32, 4), 2, b"{}", Some(&sec))?;
    sec.key[0] ^= 0xFF;
    let mismatch = || MbzError::AuthFailed("aead tag or aad mismatch");
    assert_eq!(
        decode_chunk_at_i16(&archive, 0, Some(&sec), 32 * 32 * 2),
        Err(mismatch())
    );
    assert_eq!(
        decode_volume_i16(&archive, Some(&sec), 32 * 32 * 4),
        Err(mismatch())
    );
    sec.key[0] ^= 0xFF;
    archive[72..76].copy_from_slice(&10u32.to_le_bytes());
    assert_eq!(
        decode_chunk_at_i16(&archive, 0, Some(&sec), 32 * 32 * 2),
        Err(MbzError::AuthFailed("truncated aead chunk"))
    );
    Ok(())
}

/// Verify empty volumes, zero dimensions, and invalid header counts/offsets fail cleanly.
#[test]
fn rejects_empty_encode_and_corrupt_headers() {
    let empty_err = Err(MbzError::CorruptStream("empty volume or zero dimensions"));
    assert_eq!(encode_volume_i16(&[], 32, 32, 4, 0, b"{}", None), empty_err);
    assert_eq!(
        encode_volume_i16(&[&[0i16; 4]], 0, 4, 4, 0, b"{}", None),
        empty_err
    );
    let mut raw = vec![0u8; 68];
    raw[0..4].copy_from_slice(b"MBZ\x01");
    raw[6..8].copy_from_slice(&1u16.to_le_bytes());
    raw[8..12].copy_from_slice(&8u32.to_le_bytes());
    raw[12..16].copy_from_slice(&8u32.to_le_bytes());
    raw[16..20].copy_from_slice(&1u32.to_le_bytes());
    let hdr_err = Err(MbzError::CorruptStream(
        "invalid chunk index or meta offset",
    ));
    assert_eq!(parse_header(&raw), hdr_err);
    raw[20..24].copy_from_slice(&1u32.to_le_bytes());
    raw[24..32].copy_from_slice(&64u64.to_le_bytes());
    assert_eq!(parse_header(&raw), hdr_err);
}

/// Verify odd chunk counts (5 chunks) balance Merkle tree levels and reject truncated metadata.
#[test]
fn odd_chunk_count_merkle_tree_and_truncated_metadata_check() -> Result<(), MbzError> {
    let (slices, archive) = encode_ct((16, 16, 5), 1, b"{\"slices\":5}", None)?;
    let (hdr, vol) = decode_volume_i16(&archive, None, 16 * 16 * 5)?;
    assert_eq!((hdr.num_chunks, vol), (5, flat(&slices)));
    assert_eq!(
        extract_metadata(&archive[..archive.len() - 3]),
        Err(MbzError::CorruptStream("truncated metadata"))
    );
    let (_, empty_meta) = encode_ct((16, 16, 5), 2, b"", None)?;
    assert_eq!(extract_metadata(&empty_meta)?, b"");
    Ok(())
}

/// Verify CWE-757 downgrade, CWE-353 truncation, CWE-409 aliased bomb, and CWE-212 slack/reserved PHI.
#[test]
fn rejects_plaintext_downgrade_aliased_bomb_and_slack_space_in_replace_metadata()
-> Result<(), MbzError> {
    let (_, plain) = encode_ct((16, 16, 4), 2, b"{}", None)?;
    let sec = test_sec("tenant-a", "study-a");
    assert_eq!(
        decode_volume_i16(&plain, Some(&sec), 16 * 16 * 4),
        Err(MbzError::AuthFailed("plaintext rejected when key supplied"))
    );
    let mut aliased = plain.clone();
    let e0: [u8; 12] = aliased[64..76].try_into().unwrap_or([0; 12]);
    aliased[80..92].copy_from_slice(&e0);
    assert_eq!(
        decode_volume_i16(&aliased, None, 16 * 16 * 4),
        Err(MbzError::CorruptStream("non-contiguous chunks or slack"))
    );
    let mut resv = plain.clone();
    resv[78..80].copy_from_slice(b"HI");
    assert_eq!(
        replace_metadata(&resv, b"{}"),
        Err(MbzError::CorruptStream("nonzero reserved index bytes"))
    );
    let (_, mut enc) = encode_ct((16, 16, 4), 2, b"{}", Some(&sec))?;
    enc[16..20].copy_from_slice(&2u32.to_le_bytes());
    enc[20..24].copy_from_slice(&1u32.to_le_bytes());
    assert!(matches!(
        decode_chunk_at_i16(&enc, 0, Some(&sec), 16 * 16 * 2),
        Err(MbzError::AuthFailed(_))
    ));
    let mut enc_root = encode_ct((16, 16, 4), 2, b"{}", Some(&sec))?.1;
    enc_root[32] ^= 0xFF;
    assert_eq!(
        decode_volume_i16(&enc_root, Some(&sec), 16 * 16 * 4),
        Err(MbzError::AuthFailed("aead tag or aad mismatch"))
    );
    let mut slack = plain;
    let pre = parse_header(&slack)?.meta_offset as usize;
    let tail = slack.split_off(pre);
    slack.extend_from_slice(b"HIDDEN-PHI");
    slack.extend_from_slice(&tail);
    slack[24..32].copy_from_slice(&((pre + 10) as u64).to_le_bytes());
    assert_eq!(
        replace_metadata(&slack, b"{}"),
        Err(MbzError::CorruptStream(
            "unreferenced slack before metadata"
        ))
    );
    Ok(())
}
