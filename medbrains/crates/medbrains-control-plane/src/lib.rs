//! `MedBrains` Control Plane engines: hospital discovery intake, go-live SOPs, pricing, and PQ leases.

pub mod intake;
pub mod sop;

#[cfg(test)]
#[path = "intake_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "sop_tests.rs"]
mod sop_tests;
