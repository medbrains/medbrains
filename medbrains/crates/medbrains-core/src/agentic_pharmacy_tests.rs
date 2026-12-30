#![cfg(test)]

use crate::agentic::{AutonomyMode as M, AutonomyModule, AutonomyPolicy, StatutoryHardLock as L};
use crate::agentic_pharmacy::{
    DrugControlClass as C, FefoBatchCandidate as B, MAX_FEFO_CANDIDATE_BATCHES,
    NEAR_EXPIRY_DAYS_THRESHOLD, PharmacyRiskFlags as R, PharmacyStagingDecision as D,
    PharmacyStagingInput as In, allocate_fefo_batches, evaluate_pharmacy_staging,
};

/// Builds a hospital policy with only `pharmacy_staging` configured to `mode`.
fn policy(mode: M) -> AutonomyPolicy {
    let mut p = AutonomyPolicy::new();
    p.set_module_mode(AutonomyModule::PharmacyStaging, mode);
    p
}

/// Builds a batch candidate with explicit safety flags.
const fn b(idx: usize, days: i32, qty: u32, q: bool, cold: bool) -> B {
    B {
        batch_index: idx,
        days_to_expiry: days,
        available_qty: qty,
        quarantined: q,
        cold_chain_excursion: cold,
    }
}

/// Builds a clean baseline staging input for unit tests.
fn base(batches: Vec<B>) -> In {
    In {
        requested_qty: 10,
        control_class: C::PrescriptionOnly,
        prescription_signed: true,
        risk: R::default(),
        batches,
    }
}

/// Verifies strict FEFO ordering, unsafe-batch exclusion, and Power-of-Ten batch capping.
#[test]
fn fefo_orders_earliest_safe_batches_and_enforces_cap() {
    let list = vec![
        b(0, 0, 50, false, false),
        b(1, 30, 50, true, false),
        b(2, 45, 50, false, true),
        b(3, 300, 12, false, false),
        b(4, 120, 6, false, false),
        b(5, 180, 10, false, false),
    ];
    let (allocs, shortfall, excluded) = allocate_fefo_batches(10, &list);
    assert_eq!((shortfall, excluded, allocs.len()), (0, 3, 2));
    assert_eq!(
        (
            allocs[0].batch_index,
            allocs[0].allocated_qty,
            allocs[0].near_expiry
        ),
        (4, 6, false)
    );
    assert_eq!((allocs[1].batch_index, allocs[1].allocated_qty), (5, 4));

    let many: Vec<_> = (0..(MAX_FEFO_CANDIDATE_BATCHES + 5))
        .map(|i| b(i, 200, 1, false, false))
        .collect();
    let (capped, rem, _) = allocate_fefo_batches(100, &many);
    assert_eq!(
        (capped.len(), rem),
        (
            MAX_FEFO_CANDIDATE_BATCHES,
            100 - MAX_FEFO_CANDIDATE_BATCHES as u32
        )
    );
}

/// Verifies HandsFree auto-staging, risk-flag HITL downgrade, and insufficient-stock holds.
#[test]
fn hands_free_downgrades_risk_flags_and_holds_on_shortfall() {
    let pol = policy(M::HandsFree);
    let ok = evaluate_pharmacy_staging(&pol, &base(vec![b(0, 240, 20, false, false)]));
    assert_eq!((ok.decision, ok.hard_lock), (D::AutoStageBasket, None));

    let short = evaluate_pharmacy_staging(&pol, &base(vec![b(0, 200, 4, false, false)]));
    assert_eq!(
        (
            short.decision,
            short.shortfall_qty,
            short.allocations[0].allocated_qty
        ),
        (D::HoldInsufficientSafeStock, 6, 4)
    );

    let mut reg = base(vec![b(0, 240, 20, false, false)]);
    reg.control_class = C::RestrictedRegister;
    let mut lasa = base(vec![b(0, 240, 20, false, false)]);
    lasa.risk.lasa_warning = true;
    let mut hi = base(vec![b(0, 240, 20, false, false)]);
    hi.risk.high_alert_drug = true;
    let near = base(vec![b(0, NEAR_EXPIRY_DAYS_THRESHOLD, 20, false, false)]);
    for case in [&reg, &lasa, &hi, &near] {
        assert_eq!(
            evaluate_pharmacy_staging(&pol, case).decision,
            D::DraftStageAwaitingConfirm
        );
    }
    assert!(evaluate_pharmacy_staging(&pol, &near).allocations[0].near_expiry);
}

/// Computes the expected staging decision and optional statutory lock for one matrix tuple.
const fn expected(mode: M, class: C, signed: bool, risk: R) -> (D, Option<L>) {
    if matches!(class, C::ControlledStrict) {
        return (
            D::HardBlockedControlledSubstance,
            Some(L::ControlledSubstanceDispense),
        );
    }
    if class.requires_signed_prescription() && !signed {
        return (D::HardBlockedClinicalSignOff, Some(L::ClinicalSignOff));
    }
    if risk.clinical_safety_flagged {
        return (D::HoldForClinicalSafety, None);
    }
    if matches!(mode, M::Off) {
        return (D::ManualPolicy, None);
    }
    if matches!(mode, M::HandsFree)
        && !matches!(class, C::RestrictedRegister)
        && !risk.lasa_warning
        && !risk.high_alert_drug
    {
        return (D::AutoStageBasket, None);
    }
    (D::DraftStageAwaitingConfirm, None)
}

/// Exhaustive 192-case safety matrix proving controlled, unsigned, or unsafe drugs never auto-stage.
#[test]
fn exhaustive_safety_matrix_never_auto_stages_controlled_unsigned_or_unsafe() {
    let mut checked = 0usize;
    for mode in [M::Off, M::DraftAndConfirm, M::HandsFree] {
        let pol = policy(mode);
        for class in [
            C::Unrestricted,
            C::PrescriptionOnly,
            C::RestrictedRegister,
            C::ControlledStrict,
        ] {
            for signed in [false, true] {
                for s in [false, true] {
                    for l in [false, true] {
                        for h in [false, true] {
                            let risk = R {
                                clinical_safety_flagged: s,
                                lasa_warning: l,
                                high_alert_drug: h,
                            };
                            let input = In {
                                requested_qty: 5,
                                control_class: class,
                                prescription_signed: signed,
                                risk,
                                batches: vec![b(0, 365, 20, false, false)],
                            };
                            let plan = evaluate_pharmacy_staging(&pol, &input);
                            assert_eq!(
                                (plan.decision, plan.hard_lock),
                                expected(mode, class, signed, risk)
                            );
                            if class == C::ControlledStrict {
                                assert!(plan.allocations.is_empty());
                            }
                            checked += 1;
                        }
                    }
                }
            }
        }
    }
    assert_eq!(checked, 192);
}
