//! Local-first, sync-later outbox replay engine for `MedBrains` Desktop.
#![forbid(unsafe_code)]
mod engine;
#[cfg(test)]
mod sync_tests;
mod traits;
mod types;
pub use engine::{HttpSyncTransport, SyncEngine};
pub use traits::{OutboxStore, SyncTransport};
pub use types::{BackoffPolicy, OutboxItem, SyncEndpoint, SyncError, SyncOutcome, SyncReport};
