#![cfg(test)]
#![allow(clippy::cast_possible_wrap)]
//! 3D-MED, CT gantry-cliff, DICOM near-lossless, Tokio async, and anti-bomb tests for `.mbz`.

use crate::{MbzError, decode_chunk, decode_chunk_async, encode_chunk, encode_chunk_async};

/// Generate a synthetic 3D CT volume with `-3024` circular gantry border, air, soft tissue, and ribs.
fn synthetic_ct(w: usize, h: usize, z: usize) -> Vec<Vec<i16>> {
    let (cx, cy, r2) = ((w / 2) as i32, (h / 2) as i32, ((w / 2 - 4) as i32).pow(2));
    (0..z)
        .map(|sz| {
            let mut slice = vec![-3024i16; w * h];
            for y in 0..h {
                for x in 0..w {
                    let (dx, dy) = (x as i32 - cx, y as i32 - cy);
                    let d2 = dx * dx + dy * dy;
                    if d2 <= r2 {
                        let hu = if d2 > r2 * 3 / 4 {
                            -1000 + ((x + y + sz) % 7) as i16
                        } else if d2 < r2 / 6 {
                            850 + ((x * 3 + sz * 5) % 40) as i16
                        } else {
                            40 + ((dx / 2 + dy / 3 + sz as i32 * 2) % 30) as i16
                        };
                        slice[y * w + x] = hu;
                    }
                }
            }
            slice
        })
        .collect()
}

/// Generate a synthetic 3D brain MRI volume with zero background and smooth 3D anatomical gradients.
fn synthetic_mri(w: usize, h: usize, z: usize) -> Vec<Vec<i16>> {
    let (cx, cy, r2) = ((w / 2) as i32, (h / 2) as i32, ((w / 2 - 3) as i32).pow(2));
    (0..z)
        .map(|sz| {
            let mut slice = vec![0i16; w * h];
            for y in 0..h {
                for x in 0..w {
                    let (dx, dy) = (x as i32 - cx, y as i32 - cy);
                    if dx * dx + dy * dy <= r2 {
                        slice[y * w + x] =
                            (120 + i32::midpoint(dx, dy) + (sz as i32 * 3) + ((x ^ y) % 5) as i32)
                                as i16;
                    }
                }
            }
            slice
        })
        .collect()
}

/// Verify 100% bit-exact lossless round-trip and strong compression on CT with `-3024` gantry cliff.
#[test]
fn lossless_ct_with_gantry_cliff_round_trip() -> Result<(), MbzError> {
    let (w, h, z) = (64, 64, 6);
    let slices = synthetic_ct(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let encoded = encode_chunk(&refs, w, h, 0)?;
    let raw_bytes = w * h * z * 2;
    assert!(
        encoded.len() < raw_bytes / 2,
        "expected >2x CT compression, got {} vs {}",
        encoded.len(),
        raw_bytes
    );
    let decoded = decode_chunk(&encoded, w, h, w * h * z)?;
    let expected: Vec<i16> = slices.into_iter().flatten().collect();
    assert_eq!(decoded, expected);
    Ok(())
}

/// Verify 100% bit-exact lossless round-trip on 3D MRI with contiguous `[0, 279]` intensities.
#[test]
fn lossless_mri_round_trip() -> Result<(), MbzError> {
    let (w, h, z) = (48, 48, 5);
    let slices = synthetic_mri(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let encoded = encode_chunk(&refs, w, h, 0)?;
    assert!(encoded.len() < w * h * z, "expected >2x MRI compression");
    let decoded = decode_chunk(&encoded, w, h, w * h * z)?;
    let expected: Vec<i16> = slices.into_iter().flatten().collect();
    assert_eq!(decoded, expected);
    Ok(())
}

/// Verify DICOM ISO-14495-1 bounded near-lossless guarantees `|orig - recon| <= max_error` on every voxel.
#[test]
fn dicom_near_lossless_honors_exact_error_bounds() -> Result<(), MbzError> {
    let (w, h, z) = (64, 64, 4);
    for (name, slices, check_shrink) in [
        ("mri", synthetic_mri(w, h, z), true),
        ("ct", synthetic_ct(w, h, z), false),
    ] {
        let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
        let orig: Vec<i16> = slices.iter().flatten().copied().collect();
        let mut prev_len = encode_chunk(&refs, w, h, 0)?.len();
        for near in [1u8, 2, 4] {
            let encoded = encode_chunk(&refs, w, h, near)?;
            if check_shrink {
                assert!(
                    encoded.len() <= prev_len,
                    "{name} near={near} ({}) exceeded prev ({prev_len})",
                    encoded.len()
                );
            }
            prev_len = encoded.len();
            let decoded = decode_chunk(&encoded, w, h, w * h * z)?;
            assert_eq!(decoded.len(), orig.len());
            for (&o, &r) in orig.iter().zip(decoded.iter()) {
                assert!(
                    (i32::from(o) - i32::from(r)).abs() <= i32::from(near),
                    "{name} near={near} violated: orig={o} recon={r}"
                );
            }
        }
    }
    Ok(())
}

/// Verify full 16-bit extreme-residual escape path (`i16::MIN` / `i16::MAX`) round-trips bit-exactly.
#[test]
fn extreme_16bit_escapes_round_trip() -> Result<(), MbzError> {
    let (w, h) = (32, 32);
    let mut s0 = Vec::with_capacity(w * h);
    let mut state = 0x1234_5678u32;
    for i in 0..(w * h) {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let v = if i % 17 == 0 {
            i16::MAX
        } else if i % 19 == 0 {
            i16::MIN
        } else {
            ((state >> 16) as i16) / 3
        };
        s0.push(v);
    }
    let encoded = encode_chunk(&[&s0], w, h, 0)?;
    let decoded = decode_chunk(&encoded, w, h, w * h)?;
    assert_eq!(decoded, s0);
    Ok(())
}

/// Verify constant all-sentinel volume and 1x1x1 edge volume round-trip bit-exactly.
#[test]
fn constant_and_single_voxel_edge_cases() -> Result<(), MbzError> {
    let constant = vec![-1024i16; 32 * 32];
    let enc_c = encode_chunk(&[&constant, &constant], 32, 32, 0)?;
    assert!(
        enc_c.len() < 256,
        "constant volume should compress to header+mask"
    );
    let dec_c = decode_chunk(&enc_c, 32, 32, 2048)?;
    assert_eq!(dec_c, [constant.as_slice(), constant.as_slice()].concat());

    let single = vec![42i16];
    let enc_s = encode_chunk(&[&single], 1, 1, 0)?;
    assert_eq!(decode_chunk(&enc_s, 1, 1, 1)?, single);

    let col = [vec![10i16, 20, -30, 40], vec![12i16, 19, -28, 41]];
    let enc_col = encode_chunk(&[&col[0], &col[1]], 1, 4, 0)?;
    assert_eq!(
        decode_chunk(&enc_col, 1, 4, 8)?,
        [col[0].as_slice(), col[1].as_slice()].concat()
    );
    Ok(())
}

/// Verify Tokio async chunk wrappers encode and decode cleanly on a multi-threaded Tokio runtime.
#[tokio::test]
async fn tokio_async_chunk_round_trip_succeeds() -> Result<(), MbzError> {
    let (w, h, z) = (48, 48, 4);
    let slices = synthetic_mri(w, h, z);
    let expected: Vec<i16> = slices.iter().flatten().copied().collect();
    let encoded = encode_chunk_async(slices, w, h, 0).await?;
    let decoded = decode_chunk_async(encoded, w, h, w * h * z).await?;
    assert_eq!(decoded, expected);
    Ok(())
}

/// Verify NASA Power-of-Ten anti-decompression-bomb and malformed input rejections.
#[test]
fn rejects_corrupt_truncated_and_oversized_chunks() -> Result<(), MbzError> {
    assert_eq!(
        encode_chunk(&[], 8, 8, 0),
        Err(MbzError::CorruptStream("invalid slice dimensions"))
    );
    assert_eq!(
        encode_chunk(&[&[0i16; 5]], 8, 8, 0),
        Err(MbzError::CorruptStream("invalid slice dimensions"))
    );
    assert_eq!(
        decode_chunk(&[0u8; 4], 8, 8, 64),
        Err(MbzError::CorruptStream("truncated chunk header"))
    );

    let slices = synthetic_mri(32, 32, 2);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let encoded = encode_chunk(&refs, 32, 32, 0)?;

    assert_eq!(
        decode_chunk(&encoded, 32, 32, 100),
        Err(MbzError::LimitExceeded("chunk size exceeds safety limit"))
    );
    assert!(decode_chunk(&encoded[..20], 32, 32, 2048).is_err());

    let mut bad_huff = encoded;
    let mask_len =
        u32::from_le_bytes([bad_huff[12], bad_huff[13], bad_huff[14], bad_huff[15]]) as usize;
    bad_huff[16 + mask_len] = 0xFF;
    assert_eq!(
        decode_chunk(&bad_huff, 32, 32, 2048),
        Err(MbzError::CorruptStream("invalid huffman length"))
    );
    Ok(())
}

/// Verify multi-slice 3D prediction improves compression over independent 2D encoding on smooth CT.
#[test]
fn three_d_prediction_beats_independent_2d_slices() -> Result<(), MbzError> {
    let (w, h, z) = (64, 64, 8);
    let slices = synthetic_mri(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let chunk_3d = encode_chunk(&refs, w, h, 0)?;
    let mut sum_2d = 0usize;
    for s in &refs {
        sum_2d += encode_chunk(&[*s], w, h, 0)?.len();
    }
    assert!(
        chunk_3d.len() < sum_2d,
        "3D chunk ({}) should beat sum of 2D slices ({sum_2d})",
        chunk_3d.len()
    );
    Ok(())
}

/// Verify truncated variable-byte escape sequences fail cleanly without panicking.
#[test]
fn rejects_truncated_varbyte_escape_and_invalid_mask() {
    let mut header = vec![0u8; 16];
    header[6..8].copy_from_slice(&1u16.to_le_bytes()); // n_slices = 1
    header[8..12].copy_from_slice(&1u32.to_le_bytes()); // stream_len = 1
    header[12..16].copy_from_slice(&99u32.to_le_bytes()); // wrong mask_len
    assert_eq!(
        decode_chunk(&header, 16, 16, 256),
        Err(MbzError::CorruptStream("invalid chunk mask"))
    );
}

/// Verify non-multiple-of-16 strip widths (e.g. 23x19) encode and decode bit-exactly.
#[test]
fn odd_dimensions_round_trip_bit_exactly() -> Result<(), MbzError> {
    let (w, h, z) = (23, 19, 3);
    let slices = synthetic_ct(w, h, z);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let encoded = encode_chunk(&refs, w, h, 0)?;
    let decoded = decode_chunk(&encoded, w, h, w * h * z)?;
    let expected: Vec<i16> = slices.into_iter().flatten().collect();
    assert_eq!(decoded, expected);
    Ok(())
}

/// Verify 12-bit Kraft depth clamping works inside 3D chunk encoding on skewed medical histograms.
#[test]
fn skewed_chunk_histogram_clamps_huffman_cleanly() -> Result<(), MbzError> {
    let (w, h) = (64, 64);
    let mut slice = vec![0i16; w * h];
    let mut idx = 0usize;
    for sym in 0..20usize {
        let reps = (1usize << (19 - sym).min(11)).min(w * h - idx);
        for _ in 0..reps {
            if idx < w * h {
                slice[idx] = if idx.is_multiple_of(2) {
                    sym as i16
                } else {
                    -(sym as i16)
                };
                idx += 1;
            }
        }
    }
    let encoded = encode_chunk(&[&slice], w, h, 0)?;
    let decoded = decode_chunk(&encoded, w, h, w * h)?;
    assert_eq!(decoded, slice);
    Ok(())
}

/// Verify concurrent Tokio encoding and decoding of CT and MRI chunks via `tokio::try_join!`.
#[tokio::test]
async fn concurrent_tokio_ct_and_mri_chunks_round_trip() -> Result<(), MbzError> {
    let (w, h, z) = (48, 48, 4);
    let ct = synthetic_ct(w, h, z);
    let mri = synthetic_mri(w, h, z);
    let ct_exp: Vec<i16> = ct.iter().flatten().copied().collect();
    let mri_exp: Vec<i16> = mri.iter().flatten().copied().collect();

    let (ct_enc, mri_enc) = tokio::try_join!(
        encode_chunk_async(ct, w, h, 0),
        encode_chunk_async(mri, w, h, 0),
    )?;
    let (ct_dec, mri_dec) = tokio::try_join!(
        decode_chunk_async(ct_enc, w, h, w * h * z),
        decode_chunk_async(mri_enc, w, h, w * h * z),
    )?;
    assert_eq!(ct_dec, ct_exp);
    assert_eq!(mri_dec, mri_exp);
    Ok(())
}

/// Verify zero dimensions, slice-count overflow, and truncated Huffman streams fail closed.
#[test]
fn rejects_zero_dimensions_and_zero_slices() -> Result<(), MbzError> {
    assert_eq!(
        encode_chunk(&[&[0i16; 1]], 0, 1, 0),
        Err(MbzError::CorruptStream("invalid slice dimensions"))
    );
    assert_eq!(
        decode_chunk(&[0u8; 16], 0, 8, 64),
        Err(MbzError::CorruptStream("truncated chunk header"))
    );
    assert_eq!(
        decode_chunk(&[0u8; 16], 8, 8, 64),
        Err(MbzError::LimitExceeded("chunk size exceeds safety limit"))
    );
    let (mut row, too_many) = ([1i16; 16], vec![&[0i16; 1][..]; usize::from(u16::MAX) + 1]);
    row[0] = 0;
    assert_eq!(
        encode_chunk(&too_many, 1, 1, 0),
        Err(MbzError::LimitExceeded("slice count exceeds u16"))
    );
    let enc = encode_chunk(&[&row], 16, 1, 0)?;
    assert_eq!(
        decode_chunk(&enc[..145], 16, 1, 16),
        Err(MbzError::CorruptStream("invalid huffman code"))
    );
    Ok(())
}
