//! `MedBrains` Control Plane engines: hospital discovery intake, go-live SOPs, pricing, and PQ leases.

pub mod infra_cloud_parsers;
pub mod infra_parsers;
pub mod infra_pricing;
pub mod intake;
pub mod lease;
pub mod lease_types;
pub mod pricing;
pub mod pricing_types;
pub mod sop;

#[cfg(test)]
#[path = "infra_cloud_parsers_tests.rs"]
mod infra_cloud_parsers_tests;

#[cfg(test)]
#[path = "infra_parsers_tests.rs"]
mod infra_parsers_tests;

#[cfg(test)]
#[path = "infra_pricing_tests.rs"]
mod infra_pricing_tests;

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
