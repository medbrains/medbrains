#![forbid(unsafe_code)]

//! Core cryptography, data types, and SQLite schema for the `MedBrains` Desktop offline vault.
//!
//! Zero plaintext PHI is stored on disk: cached patient records, queued offline mutations, and
//! offline audit entries are AEAD-sealed with Argon2id + HKDF-SHA256 keys derived from the
//! paired device's OS-keystore secret and staff PIN. Lookups use keyed HMAC-SHA256 blind indexes.

/// Key derivation, AEAD record encryption, blind-index HMAC, and audit chain hashing.
pub mod crypto;
#[cfg(test)]
mod crypto_tests;
/// OS-native keystore (`macOS Keychain`, `Windows DPAPI`) and in-memory test store.
pub mod keystore;
#[cfg(test)]
mod keystore_tests;
/// Idempotent SQLite DDL and hardened security pragmas (`WAL`, `FULL`, `secure_delete`).
pub mod schema;
/// Encrypted local SQLite CRUD store for patients, sync outbox, offline IDs, and wipe.
pub mod store;
#[cfg(test)]
mod store_tests;
/// Public vault error, pairing, offline ID block, outbox, and status types.
pub mod types;

pub use crypto::{SALT_LEN, VaultKeys, chain_hash};
pub use keystore::{DeviceKeyStore, InMemoryKeyStore, OsKeyStore};
pub use schema::initialize as init_schema;
pub use store::EncryptedVault;
pub use types::{
    DevicePairing, OfflineIdBlock, OutboxEntry, PatientRecord, QueuedMutation, VaultError,
    VaultStatus,
};
