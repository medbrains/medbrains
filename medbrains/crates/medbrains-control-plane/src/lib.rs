//! `MedBrains` Control Plane engines: hospital discovery intake, go-live SOPs, pricing, and PQ leases.

pub mod intake;
pub mod lease;
pub mod lease_types;
pub mod pricing;
pub mod pricing_types;
pub mod sop;

#[cfg(test)]
#[path = "intake_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "lease_tests.rs"]
mod lease_tests;

#[cfg(test)]
#[path = "pricing_tests.rs"]
mod pricing_tests;

#[cfg(test)]
#[path = "sop_tests.rs"]
mod sop_tests;
