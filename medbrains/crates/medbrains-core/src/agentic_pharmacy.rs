//! Deterministic Pharmacy FEFO staging engine with immovable controlled-substance hard locks.

use serde::{Deserialize, Serialize};

use crate::agentic::{AutonomyMode, AutonomyModule, AutonomyPolicy, StatutoryHardLock};

/// Maximum candidate batches processed per staging call (Power-of-Ten upper bound).
pub const MAX_FEFO_CANDIDATE_BATCHES: usize = 64;
/// Days-to-expiry threshold at or below which a safe batch is flagged near-expiry.
pub const NEAR_EXPIRY_DAYS_THRESHOLD: i32 = 90;

/// Regulatory control tier for a prescribed or dispensed medication.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum DrugControlClass {
    Unrestricted,
    PrescriptionOnly,
    RestrictedRegister,
    ControlledStrict,
}

impl DrugControlClass {
    /// Returns `true` when this drug class triggers [`StatutoryHardLock::ControlledSubstanceDispense`].
    pub const fn is_controlled_hard_lock(self) -> bool {
        matches!(self, Self::ControlledStrict)
    }

    /// Returns `true` when dispensing requires a signed clinician prescription.
    pub const fn requires_signed_prescription(self) -> bool {
        !matches!(self, Self::Unrestricted)
    }
}

/// One candidate shelf batch evaluated by the deterministic FEFO allocator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct FefoBatchCandidate {
    pub batch_index: usize,
    pub days_to_expiry: i32,
    pub available_qty: u32,
    pub quarantined: bool,
    pub cold_chain_excursion: bool,
}

impl FefoBatchCandidate {
    /// Returns `true` only when the batch is non-empty, unexpired, unquarantined, and intact.
    pub const fn is_dispensable(self) -> bool {
        self.available_qty > 0
            && self.days_to_expiry > 0
            && !self.quarantined
            && !self.cold_chain_excursion
    }
}

/// One batch slice chosen by the FEFO allocator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct FefoAllocation {
    pub batch_index: usize,
    pub allocated_qty: u32,
    pub days_to_expiry: i32,
    pub near_expiry: bool,
}

/// Clinical safety and high-risk medication flags checked during FEFO staging.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct PharmacyRiskFlags {
    pub clinical_safety_flagged: bool,
    pub lasa_warning: bool,
    pub high_alert_drug: bool,
}

/// Full input to [`evaluate_pharmacy_staging`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PharmacyStagingInput {
    pub requested_qty: u32,
    pub control_class: DrugControlClass,
    pub prescription_signed: bool,
    #[serde(default)]
    pub risk: PharmacyRiskFlags,
    pub batches: Vec<FefoBatchCandidate>,
}

/// Deterministic staging outcome returned to the pharmacy desk and kernel audit log.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PharmacyStagingDecision {
    HardBlockedControlledSubstance,
    HardBlockedClinicalSignOff,
    HoldForClinicalSafety,
    HoldInsufficientSafeStock,
    ManualPolicy,
    DraftStageAwaitingConfirm,
    AutoStageBasket,
}

/// Complete deterministic staging plan returned by [`evaluate_pharmacy_staging`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PharmacyStagingPlan {
    pub decision: PharmacyStagingDecision,
    pub policy_mode: AutonomyMode,
    pub hard_lock: Option<StatutoryHardLock>,
    pub allocations: Vec<FefoAllocation>,
    pub shortfall_qty: u32,
    pub excluded_unsafe_batches: usize,
    pub rationale: &'static str,
}

/// Allocates up to `requested_qty` across safe candidate batches in deterministic FEFO order.
pub fn allocate_fefo_batches(
    requested_qty: u32,
    batches: &[FefoBatchCandidate],
) -> (Vec<FefoAllocation>, u32, usize) {
    let capped = &batches[..batches.len().min(MAX_FEFO_CANDIDATE_BATCHES)];
    let (mut safe, mut excluded) = (Vec::with_capacity(capped.len()), 0usize);
    for &b in capped {
        if b.is_dispensable() {
            safe.push(b);
        } else if b.available_qty > 0 {
            excluded += 1;
        }
    }
    safe.sort_by_key(|b| (b.days_to_expiry, b.batch_index));
    let (mut rem, mut allocs) = (requested_qty, Vec::new());
    for b in safe {
        if rem == 0 {
            break;
        }
        let take = rem.min(b.available_qty);
        let near = b.days_to_expiry <= NEAR_EXPIRY_DAYS_THRESHOLD;
        allocs.push(FefoAllocation {
            batch_index: b.batch_index,
            allocated_qty: take,
            days_to_expiry: b.days_to_expiry,
            near_expiry: near,
        });
        rem -= take;
    }
    (allocs, rem, excluded)
}

/// Evaluates whether a pharmacy order line may auto-stage, draft-stage, or must hard-block.
pub fn evaluate_pharmacy_staging(
    policy: &AutonomyPolicy,
    input: &PharmacyStagingInput,
) -> PharmacyStagingPlan {
    use PharmacyStagingDecision as D;
    let mode = policy.mode_for(AutonomyModule::PharmacyStaging);
    let gate = if input.control_class.is_controlled_hard_lock() {
        Some((
            D::HardBlockedControlledSubstance,
            Some(StatutoryHardLock::ControlledSubstanceDispense),
            "controlled substance requires pharmacist verification",
        ))
    } else if input.control_class.requires_signed_prescription() && !input.prescription_signed {
        Some((
            D::HardBlockedClinicalSignOff,
            Some(StatutoryHardLock::ClinicalSignOff),
            "signed clinician prescription required",
        ))
    } else if input.risk.clinical_safety_flagged {
        Some((
            D::HoldForClinicalSafety,
            None,
            "clinical safety alert requires pharmacist review",
        ))
    } else {
        None
    };
    if let Some((decision, hard_lock, rationale)) = gate {
        return PharmacyStagingPlan {
            decision,
            policy_mode: mode,
            hard_lock,
            allocations: Vec::new(),
            shortfall_qty: input.requested_qty,
            excluded_unsafe_batches: 0,
            rationale,
        };
    }
    finalize_stock_plan(mode, input)
}

/// Computes FEFO allocations and applies autonomy-mode plus LASA, high-alert, and near-expiry rules.
fn finalize_stock_plan(
    policy_mode: AutonomyMode,
    input: &PharmacyStagingInput,
) -> PharmacyStagingPlan {
    use PharmacyStagingDecision as D;
    let (allocations, shortfall_qty, excluded_unsafe_batches) =
        allocate_fefo_batches(input.requested_qty, &input.batches);
    let force_hitl = input.control_class == DrugControlClass::RestrictedRegister
        || input.risk.lasa_warning
        || input.risk.high_alert_drug
        || allocations.iter().any(|a| a.near_expiry);
    let (decision, rationale) = if input.requested_qty == 0 || shortfall_qty > 0 {
        (D::HoldInsufficientSafeStock, "insufficient safe stock")
    } else if policy_mode == AutonomyMode::Off {
        (D::ManualPolicy, "autonomy Off; pick manually")
    } else if policy_mode == AutonomyMode::HandsFree && !force_hitl {
        (D::AutoStageBasket, "safe FEFO basket auto-staged")
    } else {
        (D::DraftStageAwaitingConfirm, "FEFO basket drafted for HITL")
    };
    PharmacyStagingPlan {
        decision,
        policy_mode,
        hard_lock: None,
        allocations,
        shortfall_qty,
        excluded_unsafe_batches,
        rationale,
    }
}
