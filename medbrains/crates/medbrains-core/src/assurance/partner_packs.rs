//! Partner-type assurance packs (MB-148): required assurance floors, allowed
//! data tiers, credential rotation windows, and consent/audit mandates.

use serde::{Deserialize, Serialize};

use super::{
    AppLevel as A, AssuranceFloor, AuthStrength as U, DataTier as T, DeviceLevel as D,
    EnforcementMode as M, PersonProofing as P, PolicyDecision, SessionAssurance,
    evaluate_against_floor, fl, level_enum,
};

level_enum! { "External partner categories.", PartnerType { InsurerTpa, OutsideLab, PaymentGateway, Government, Vendor, PharmaDistributor } }

/// Security and compliance baseline pack for a [`PartnerType`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PartnerPack {
    pub partner_type: PartnerType,
    pub floor: AssuranceFloor,
    pub allowed_tiers: &'static [T],
    pub credential_rotation_days: u16,
    pub requires_patient_consent: bool,
    pub requires_audit_trail: bool,
}
const CLIN: &[T] = &[T::Public, T::Internal, T::ClinicalPhi];
const OPS: &[T] = &[T::Public, T::Internal];

/// Constructs a static [`PartnerPack`] with audit trail unconditionally enabled.
const fn pk(p: PartnerType, floor: AssuranceFloor, clinical: bool, days: u16) -> PartnerPack {
    PartnerPack {
        partner_type: p,
        floor,
        allowed_tiers: if clinical { CLIN } else { OPS },
        credential_rotation_days: days,
        requires_patient_consent: clinical,
        requires_audit_trail: true,
    }
}
/// Returns the static compliance pack for `p`.
pub const fn partner_pack(p: PartnerType) -> PartnerPack {
    match p {
        PartnerType::InsurerTpa => pk(p, fl(U::Aal2, P::Ial2, D::D1, A::A1), true, 90),
        PartnerType::OutsideLab => pk(p, fl(U::Aal2, P::Ial2, D::D2, A::A1), true, 90),
        PartnerType::PaymentGateway => pk(p, fl(U::Aal2, P::Ial2, D::D2, A::A2), false, 60),
        PartnerType::Government => pk(p, fl(U::Aal3, P::Ial3, D::D2, A::A2), true, 30),
        PartnerType::Vendor => pk(p, fl(U::Aal2, P::Ial1, D::D1, A::A1), false, 90),
        PartnerType::PharmaDistributor => pk(p, fl(U::Aal2, P::Ial2, D::D1, A::A1), false, 90),
    }
}
impl PartnerPack {
    /// Returns `true` when this partner category is permitted to handle `tier`.
    pub fn allows_tier(&self, tier: T) -> bool {
        self.allowed_tiers.contains(&tier)
    }
    /// Evaluates a partner session against both tier allowlist and assurance floor.
    pub fn evaluate(&self, s: &SessionAssurance, tier: T, mode: M) -> PolicyDecision {
        evaluate_against_floor(s, self.floor, self.allows_tier(tier), mode)
    }
}
