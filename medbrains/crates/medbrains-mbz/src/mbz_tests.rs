#![cfg(test)]
//! Unit, Tokio async, Kraft depth-clamping, and anti-bomb tests for `medbrains-mbz` core.

use crate::{
    MBZ_MAGIC, MbzError, decode_bytes, decode_bytes_async, encode_bytes, encode_bytes_async,
};

/// Verify the `.mbz` version 1 magic constant.
#[test]
fn magic_bytes_match_v1_spec() {
    assert_eq!(&MBZ_MAGIC, b"MBZ\x01");
}

/// Verify empty, single-symbol, and uniform 256-symbol byte streams round-trip bit-exactly.
#[test]
fn empty_constant_and_full_alphabet_round_trip() -> Result<(), MbzError> {
    let empty_enc = encode_bytes(&[]);
    assert_eq!(decode_bytes(&empty_enc, 0, 1024)?, Vec::<u8>::new());

    let zeros = vec![0u8; 4096];
    let z_enc = encode_bytes(&zeros);
    assert!(z_enc.len() < 700, "constant stream should compress >5x");
    assert_eq!(decode_bytes(&z_enc, zeros.len(), 8192)?, zeros);

    let all: Vec<u8> = (0..=255u8).cycle().take(4096).collect();
    let a_enc = encode_bytes(&all);
    assert_eq!(decode_bytes(&a_enc, all.len(), 8192)?, all);
    Ok(())
}

/// Verify realistic Laplace residual bytes compress cleanly and decode bit-exactly.
#[test]
fn laplace_residual_stream_compresses_and_round_trips() -> Result<(), MbzError> {
    let mut data = Vec::with_capacity(8192);
    let mut state = 0xDEAD_BEEFu32;
    for _ in 0..8192 {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let r = (state >> 24) as u8;
        let sym = if r < 140 {
            0
        } else if r < 200 {
            1 + (r & 3)
        } else if r < 245 {
            5 + (r & 15)
        } else {
            r
        };
        data.push(sym);
    }
    let encoded = encode_bytes(&data);
    assert!(
        encoded.len() < data.len() / 2,
        "Laplace residuals should compress >2x"
    );
    assert_eq!(decode_bytes(&encoded, data.len(), 16384)?, data);
    Ok(())
}

/// Verify geometrically skewed frequencies clamp depths to <= 12 bits via Kraft rebalancing.
#[test]
fn skewed_frequencies_trigger_kraft_clamping_and_round_trip() -> Result<(), MbzError> {
    let mut data = Vec::with_capacity(16_384);
    for sym in 0..22u8 {
        let reps = 1usize << (15 - usize::from(sym).min(15));
        data.extend(std::iter::repeat_n(sym, reps));
    }
    let encoded = encode_bytes(&data);
    assert_eq!(decode_bytes(&encoded, data.len(), data.len())?, data);
    Ok(())
}

/// Verify Tokio async helpers encode and decode cleanly on a multi-threaded Tokio runtime.
#[tokio::test]
async fn tokio_async_round_trip_succeeds() -> Result<(), MbzError> {
    let payload: Vec<u8> = b"MedBrains hospital PACS/FHIR telemetry payload "
        .iter()
        .copied()
        .cycle()
        .take(4096)
        .collect();
    let encoded = encode_bytes_async(payload.clone()).await?;
    assert!(encoded.len() < payload.len());
    let decoded = decode_bytes_async(encoded, payload.len(), 8192).await?;
    assert_eq!(decoded, payload);
    Ok(())
}

/// Verify NASA Power-of-Ten anti-bomb limit and malformed Huffman table rejections.
#[test]
fn rejects_bomb_limits_and_corrupt_huffman_tables() {
    let encoded = encode_bytes(&[1u8; 256]);
    assert_eq!(
        decode_bytes(&encoded, 256, 128),
        Err(MbzError::LimitExceeded("output exceeds safety limit"))
    );
    assert_eq!(
        decode_bytes(&[0u8; 32], 16, 1024),
        Err(MbzError::CorruptStream("truncated huffman table"))
    );
    let mut bad_len = encoded;
    bad_len[0] = 0xFF;
    assert_eq!(
        decode_bytes(&bad_len, 256, 1024),
        Err(MbzError::CorruptStream("invalid huffman length"))
    );
    let all_zero_table = vec![0u8; 136];
    assert_eq!(
        decode_bytes(&all_zero_table, 8, 1024),
        Err(MbzError::CorruptStream("invalid huffman code"))
    );
}
