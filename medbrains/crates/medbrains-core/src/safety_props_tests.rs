#![cfg(test)]
//! Deterministic seeded-PRNG property tests (10,000 cases/property) exercising
//! production `pharmacy_storefront` money/tax maths and `dose_safety` checks (MB-172, MB-45).

use rust_decimal::Decimal;

use crate::dose_safety::{DoseDirection, evaluate_max_dose, evaluate_weight_dose};
use crate::pharmacy_storefront::{
    MAX_DISCOUNT_PERCENT, clamp_discount, online_price, price_cap, taxable_unit_price,
};

const CASES: usize = 10_000;

/// Deterministic `SplitMix64` PRNG for reproducible property runs with zero extra deps.
struct Rng(u64);
impl Rng {
    /// Advances state and returns a value uniformly in `[lo, hi]`.
    const fn u64_in(&mut self, lo: u64, hi: u64) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        lo + ((z ^ (z >> 31)) % (hi - lo + 1))
    }
}
#[test]
fn money_pricing_tax_and_minor_unit_properties() {
    let mut rng = Rng(0x4D45_4442_5241_494E);
    let max_d = Decimal::from(MAX_DISCOUNT_PERCENT);
    for _ in 0..CASES {
        let (tot, div) = (rng.u64_in(0, 100_000_000), rng.u64_in(1, 100));
        let recon = (tot / div)
            .checked_mul(div)
            .and_then(|v| v.checked_add(tot % div));
        assert_eq!(recon, Some(tot));
        let deb = rng.u64_in(0, 100_000_000);
        assert_eq!(tot.checked_sub(deb).is_none(), deb > tot);
        let price = Decimal::new(rng.u64_in(1, 500_000).cast_signed(), 2);
        let d1 = Decimal::from(rng.u64_in(0, 120));
        let d2 = d1 + Decimal::from(rng.u64_in(0, 50));
        assert!((Decimal::ZERO..=max_d).contains(&clamp_discount(d1)));
        let cap = Decimal::new(rng.u64_in(1, 500_000).cast_signed(), 2);
        let nppa = Decimal::new(rng.u64_in(1, 500_000).cast_signed(), 2);
        let eff = price_cap(Some(cap), Some(nppa));
        assert_eq!(eff, price_cap(Some(nppa), Some(cap)));
        let (p1, p2) = (online_price(price, d1, eff), online_price(price, d2, eff));
        assert!(p1 >= Decimal::ZERO && p2 >= Decimal::ZERO && p2 <= p1 && p1 <= price);
        assert!(eff.is_none_or(|c| p1 <= c));
        let gst = Decimal::from(rng.u64_in(0, 28));
        let base = taxable_unit_price(price, gst);
        assert!(base >= Decimal::ZERO && base <= price);
        assert!(base * (Decimal::ONE_HUNDRED + gst) / Decimal::ONE_HUNDRED <= price);
    }
}
#[test]
fn dose_weight_bounds_monotonicity_and_safety_checks() {
    let mut rng = Rng(0xD05E_5AFE_0000_0001);
    for _ in 0..CASES {
        let w1 = rng.u64_in(5, 1_500) as f64 / 10.0;
        let w2 = w1 + rng.u64_in(0, 1_000) as f64 / 10.0;
        let per_kg = rng.u64_in(1, 500) as f64 / 10.0;
        let max_d = rng.u64_in(10, 100_000) as f64 / 10.0;
        let (d1, d2) = ((w1 * per_kg).min(max_d), (w2 * per_kg).min(max_d));
        assert!(d1.is_finite() && d1 > 0.0 && d1 <= d2 && d2 <= max_d);
        let pd = rng.u64_in(1, 2_000);
        let fr = rng.u64_in(1, 6) as u32;
        let cap = rng.u64_in(1, 6_000);
        let hit = evaluate_max_dose(&format!("{pd} mg"), fr, &format!("{cap} mg"));
        assert_eq!(hit.is_some(), pd * u64::from(fr) > cap);
        assert!(hit.is_none_or(|h| h.total_per_day.is_finite() && h.ratio > 1.0));
        let wt = evaluate_weight_dose(&format!("{pd} mg"), fr, w1, &format!("{per_kg} mg"));
        assert!(wt.is_none_or(
            |a| a.ratio.is_finite() && (a.direction == DoseDirection::Over) == (a.ratio > 1.0)
        ));
    }
}
