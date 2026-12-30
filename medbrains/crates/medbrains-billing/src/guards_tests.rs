#![cfg(test)]
//! Regression tests for billing money-safety guards (BIL-1, BIL-2, BIL-4, BIL-5, BIL-6).

use crate::guards as g;
use medbrains_core::billing::InvoiceStatus as S;
use rust_decimal::Decimal as D;

/// BIL-1..BIL-6: verify credit notes, discounts, items, write-offs, and concessions.
#[test]
fn billing_money_safety_guards_reject_exploits() {
    let (k, z) = (D::from(1_000), D::ZERO);
    assert!(g::credit_note_guard(S::Paid, k, k, z, D::ONE).is_err());
    assert!(g::credit_note_guard(S::Paid, k, z, D::from(700), D::from(300)).is_ok());
    assert!(g::credit_note_guard(S::Paid, k, z, D::from(700), D::from(301)).is_err());
    for s in [S::Draft, S::Issued, S::Cancelled, S::Refunded] {
        assert!(g::credit_note_guard(s, k, z, z, D::ONE).is_err());
        assert!(g::write_off_refusal(s, k, z, D::ONE).is_err() || s == S::Issued);
    }
    for (kind, v) in [("percentage", 15), ("fixed", 250), ("concession", 100)] {
        assert!(g::validate_discount(kind, D::from(v)).is_ok());
    }
    for (kind, v) in [("bogus", 10), ("percentage", 0), ("fixed", -5)] {
        assert!(g::validate_discount(kind, D::from(v)).is_err());
    }
    assert!(g::validate_discount("percentage", D::from(101)).is_err());
    assert!(g::validate_item(2, D::from(500), D::from(18)).is_ok());
    for (q, p, t) in [(0, 500, 0), (-3, 500, 0), (1, -1, 0), (1, 100, 101)] {
        assert!(g::validate_item(q, D::from(p), D::from(t)).is_err());
    }
    assert!(g::write_off_refusal(S::PartiallyPaid, k, D::from(400), D::from(601)).is_err());
    assert!(g::concession_refusal(S::Issued, k, z, D::from(200)).is_ok());
    assert!(g::concession_refusal(S::PartiallyPaid, k, D::from(500), D::from(600)).is_err());
    for s in [S::Paid, S::Cancelled, S::Refunded] {
        assert!(g::concession_refusal(s, k, z, D::from(200)).is_err());
    }
}
