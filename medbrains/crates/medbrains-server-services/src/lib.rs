//! Shared cross-domain server services — helpers many domain crates reuse that
//! are heavier than the framework glue in `medbrains-server-core` (e.g. the LLM
//! access layer, and — later — the billing auto-charge helpers).
//!
//! Domain crates depend on this instead of reaching into sibling route modules,
//! keeping the dependency graph acyclic.

pub mod billing;
pub mod billing_lanes;
pub mod charge_queue;
pub mod clinical_safety_snapshot;
pub mod llm;
pub mod mrd_lock;
pub mod opd_number;
pub mod patient_identity;
pub mod patient_match;
pub mod pharmacy_customer;
pub mod public_id;
mod reversal_share;
pub mod room_eligibility;
