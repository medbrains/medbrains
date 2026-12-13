//! `MedBrains` `.mbz` pure-Rust, Tokio-compatible compression crate (`#![forbid(unsafe_code)]`).
//!
//! Zero external C compression libraries. This core foundation provides the `.mbz` version 1
//! magic header, exhaustive `MbzError`, a length-limited 12-bit canonical Huffman entropy coder,
//! 3D-MED medical chunk compression, `aws-lc-rs` `AES-256-GCM` AEAD + SHA-256 Merkle primitives,
//! and `tokio::task::spawn_blocking` async wrappers so CPU-bound work never stalls Axum reactors.

mod codec;
#[cfg(test)]
mod codec_tests;
mod container;
#[cfg(test)]
mod container_tests;
mod crypto;
#[cfg(test)]
mod crypto_tests;
mod huff;
#[cfg(test)]
mod mbz_tests;

use thiserror::Error;

pub use codec::{decode_chunk, encode_chunk};
pub use container::{
    MbzHeader, decode_chunk_at_i16, decode_volume_i16, encode_volume_i16, extract_metadata,
    parse_header, replace_metadata,
};
pub use crypto::{MbzSecurity, NONCE_LEN, chunk_aad, merkle_root, open_chunk, seal_chunk, sha256};
pub use huff::{decode_bytes, encode_bytes};

/// Magic bytes identifying the `.mbz` version 1 format family.
pub const MBZ_MAGIC: [u8; 4] = *b"MBZ\x01";

/// Exhaustive error type for `.mbz` compression and safety validation.
#[derive(Debug, Error, PartialEq, Eq)]
pub enum MbzError {
    /// Input violates NASA Power-of-Ten anti-decompression-bomb safety limits.
    #[error("mbz safety limit exceeded: {0}")]
    LimitExceeded(&'static str),
    /// Compressed stream or Huffman table is truncated or corrupt.
    #[error("corrupt mbz stream: {0}")]
    CorruptStream(&'static str),
    /// AEAD tag, key, tenant/study AAD, or SHA-256 Merkle root verification failed.
    #[error("mbz authentication failed: {0}")]
    AuthFailed(&'static str),
    /// Blocking worker task panicked or was cancelled on the Tokio runtime.
    #[error("mbz async worker failed")]
    TaskFailed,
}

/// Asynchronously Huffman-encode `data` on Tokio's blocking pool without stalling the reactor.
pub async fn encode_bytes_async(data: Vec<u8>) -> Result<Vec<u8>, MbzError> {
    tokio::task::spawn_blocking(move || encode_bytes(&data))
        .await
        .map_err(|_| MbzError::TaskFailed)
}

/// Asynchronously Huffman-decode `data` up to `expected_len` bytes on Tokio's blocking pool.
pub async fn decode_bytes_async(
    data: Vec<u8>,
    expected_len: usize,
    max_output_bytes: usize,
) -> Result<Vec<u8>, MbzError> {
    tokio::task::spawn_blocking(move || decode_bytes(&data, expected_len, max_output_bytes))
        .await
        .map_err(|_| MbzError::TaskFailed)?
}

/// Asynchronously encode a 3D `i16` medical chunk on Tokio's blocking pool without stalling Axum.
pub async fn encode_chunk_async(
    slices: Vec<Vec<i16>>,
    w: usize,
    h: usize,
    max_error: u8,
) -> Result<Vec<u8>, MbzError> {
    tokio::task::spawn_blocking(move || {
        let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
        encode_chunk(&refs, w, h, max_error)
    })
    .await
    .map_err(|_| MbzError::TaskFailed)?
}

/// Asynchronously decode a 3D `i16` medical chunk on Tokio's blocking pool with strict voxel caps.
pub async fn decode_chunk_async(
    data: Vec<u8>,
    w: usize,
    h: usize,
    max_chunk_voxels: usize,
) -> Result<Vec<i16>, MbzError> {
    tokio::task::spawn_blocking(move || decode_chunk(&data, w, h, max_chunk_voxels))
        .await
        .map_err(|_| MbzError::TaskFailed)?
}

/// Asynchronously encode a full `.mbz` archive volume on Tokio's blocking pool without stalling Axum.
pub async fn encode_volume_async(
    slices: Vec<Vec<i16>>,
    w: usize,
    h: usize,
    chunk_slices: u16,
    max_error: u8,
    metadata: Vec<u8>,
    sec: Option<MbzSecurity>,
) -> Result<Vec<u8>, MbzError> {
    tokio::task::spawn_blocking(move || {
        let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
        encode_volume_i16(
            &refs,
            w,
            h,
            chunk_slices,
            max_error,
            &metadata,
            sec.as_ref(),
        )
    })
    .await
    .map_err(|_| MbzError::TaskFailed)?
}

/// Asynchronously decode and authenticate a full `.mbz` archive volume on Tokio's blocking pool.
pub async fn decode_volume_async(
    archive: Vec<u8>,
    sec: Option<MbzSecurity>,
    max_voxels: usize,
) -> Result<(MbzHeader, Vec<i16>), MbzError> {
    tokio::task::spawn_blocking(move || decode_volume_i16(&archive, sec.as_ref(), max_voxels))
        .await
        .map_err(|_| MbzError::TaskFailed)?
}
