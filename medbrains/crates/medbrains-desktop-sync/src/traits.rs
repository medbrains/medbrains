//! Transport and local outbox store abstractions for the sync engine.
use crate::types::{OutboxItem, SyncError, SyncOutcome};
use async_trait::async_trait;
/// Remote transport capable of probing health and replaying outbox mutations.
#[async_trait]
pub trait SyncTransport: Send + Sync {
    /// Probes remote server health without consuming any outbox attempts.
    async fn probe_health(&self) -> Result<bool, SyncError>;
    /// Pushes a single queued outbox item with its `Idempotency-Key`.
    async fn push_item(&self, item: &OutboxItem) -> Result<SyncOutcome, SyncError>;
}
/// Local durable queue storing offline writes in FIFO order.
pub trait OutboxStore {
    /// Loads up to `limit` pending outbox items in strict FIFO order.
    fn pending_batch(&mut self, limit: usize) -> Result<Vec<OutboxItem>, SyncError>;
    /// Marks outbox item `id` as synced and removes it from pending replay.
    fn mark_synced(&mut self, id: i64) -> Result<(), SyncError>;
    /// Records a transient failure on item `id` for a later retry cycle.
    fn mark_retry(&mut self, id: i64, err: &str) -> Result<(), SyncError>;
    /// Marks item `id` for staff review so rejected clinical data is never lost.
    fn mark_needs_review(&mut self, id: i64, err: &str) -> Result<(), SyncError>;
    /// Immediately wipes local secrets and cached state after device revocation.
    fn wipe_on_revocation(&mut self) -> Result<(), SyncError>;
}
