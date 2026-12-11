//! `MedBrains` `.mbz` pure-Rust, Tokio-compatible compression crate (`#![forbid(unsafe_code)]`).
//!
//! Zero external C compression libraries. This core foundation provides the `.mbz` version 1
//! magic header, exhaustive `MbzError`, a length-limited 12-bit canonical Huffman entropy coder,
//! and `tokio::task::spawn_blocking` async wrappers so CPU-bound work never stalls Axum reactors.

mod huff;
#[cfg(test)]
mod mbz_tests;

use thiserror::Error;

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
