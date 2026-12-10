//! Identity assurance levels, data tiers, observe/enforce policy (MB-141),
//! and external partner-type packs (MB-148).
pub mod partner_packs;
#[cfg(test)]
mod tests;
use serde::{Deserialize, Serialize};
macro_rules! level_enum {
    ($doc:literal, $name:ident { $($v:ident),+ }) => {
        #[doc = $doc]
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        #[serde(rename_all = "snake_case")]
        pub enum $name { $($v),+ }
    };
}
pub(crate) use level_enum;
level_enum! { "Authenticator assurance (AAL1-AAL3).", AuthStrength { Aal1, Aal2, Aal3 } }
level_enum! { "Identity proofing (IAL1-IAL3).", PersonProofing { Ial1, Ial2, Ial3 } }
level_enum! { "Device trust posture (D0-D3).", DeviceLevel { D0, D1, D2, D3 } }
level_enum! { "Client app integrity (A0-A2).", AppLevel { A0, A1, A2 } }
level_enum! { "Data sensitivity tier.", DataTier { Public, Internal, ClinicalPhi, RestrictedMhca, BreakGlass } }
level_enum! { "Observe logs shortfalls; Enforce blocks.", EnforcementMode { Observe, Enforce } }
level_enum! { "Tri-state outcome; missing telemetry stays Unknown.", PolicyOutcome { Allow, Deny, Unknown } }
/// Minimum required assurance across all four identity dimensions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AssuranceFloor {
    pub auth: AuthStrength,
    pub proofing: PersonProofing,
    pub device: DeviceLevel,
    pub app: AppLevel,
}
/// Observed assurance claims for a session; `None` means telemetry is unavailable.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionAssurance {
    pub auth: Option<AuthStrength>,
    pub proofing: Option<PersonProofing>,
    pub device: Option<DeviceLevel>,
    pub app: Option<AppLevel>,
}
/// Result of evaluating a session against a required [`AssuranceFloor`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PolicyDecision {
    pub outcome: PolicyOutcome,
    pub would_deny: bool,
    pub required: AssuranceFloor,
}
use {
    AppLevel as A, AuthStrength as U, DeviceLevel as D, EnforcementMode as M, PersonProofing as P,
    PolicyOutcome as O,
};
/// Builds an [`AssuranceFloor`] from all four dimension thresholds.
pub(crate) const fn fl(auth: U, proofing: P, device: D, app: A) -> AssuranceFloor {
    AssuranceFloor {
        auth,
        proofing,
        device,
        app,
    }
}
/// Returns the baseline [`AssuranceFloor`] required for `tier`.
pub const fn floor_for_tier(tier: DataTier) -> AssuranceFloor {
    match tier {
        DataTier::Public => fl(U::Aal1, P::Ial1, D::D0, A::A0),
        DataTier::Internal => fl(U::Aal1, P::Ial1, D::D1, A::A1),
        DataTier::ClinicalPhi => fl(U::Aal2, P::Ial2, D::D2, A::A1),
        DataTier::RestrictedMhca => fl(U::Aal3, P::Ial3, D::D2, A::A2),
        DataTier::BreakGlass => fl(U::Aal3, P::Ial3, D::D3, A::A2),
    }
}
/// Evaluates `s` against `req` using Kleene tri-state logic (never collapses errors).
pub const fn evaluate_against_floor(
    s: &SessionAssurance,
    req: AssuranceFloor,
    ok: bool,
    mode: M,
) -> PolicyDecision {
    let failed = !ok
        || matches!(s.auth, Some(v) if (v as u8) < (req.auth as u8))
        || matches!(s.proofing, Some(v) if (v as u8) < (req.proofing as u8))
        || matches!(s.device, Some(v) if (v as u8) < (req.device as u8))
        || matches!(s.app, Some(v) if (v as u8) < (req.app as u8));
    let miss = s.auth.is_none() || s.proofing.is_none() || s.device.is_none() || s.app.is_none();
    let outcome = match (failed, miss, mode) {
        (true, _, M::Enforce) => O::Deny,
        (true, _, M::Observe) | (false, false, _) => O::Allow,
        (false, true, _) => O::Unknown,
    };
    PolicyDecision {
        outcome,
        would_deny: failed,
        required: req,
    }
}
/// Evaluates `s` against the default assurance floor for `tier`.
pub const fn evaluate_policy(s: &SessionAssurance, tier: DataTier, mode: M) -> PolicyDecision {
    evaluate_against_floor(s, floor_for_tier(tier), true, mode)
}
