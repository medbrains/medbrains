//! `MedBrains` Control Plane domain engine.
//!
//! Models preliminary hospital onboarding intake questionnaires and deterministic edition/brick
//! setup blueprints (CP-1a).

pub mod intake;

#[cfg(test)]
#[path = "intake_tests.rs"]
mod tests;
