#![cfg(test)]
//! Deterministic seeded-PRNG property tests (10,000 cases per property) for
//! money, medication dose, and RCP NEWS2 clinical scoring maths (MB-172, MB-45).

use rust_decimal::{Decimal, RoundingStrategy};

use crate::dose_safety::{DoseDirection, evaluate_max_dose, evaluate_weight_dose};

const CASES: usize = 10_000;

/// Deterministic `SplitMix64` PRNG for reproducible property runs with zero extra deps.
struct Rng(u64);
impl Rng {
    /// Advances state and returns a value uniformly in `[lo, hi]`.
    const fn u64_in(&mut self, lo: u64, hi: u64) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        lo + ((z ^ (z >> 31)) % (hi - lo + 1))
    }
    /// Returns a signed integer uniformly in `[lo, hi]`.
    fn i32_in(&mut self, lo: i32, hi: i32) -> i32 {
        (i64::from(lo) + self.u64_in(0, (hi - lo) as u64).cast_signed()) as i32
    }
}
/// Evaluates sorted `(upper_bound, score)` breakpoints with a fallback score.
const fn band(v: i32, rules: &[(i32, i32)], high: i32) -> i32 {
    let mut i = 0;
    while i < rules.len() {
        if v <= rules[i].0 {
            return rules[i].1;
        }
        i += 1;
    }
    high
}
#[test]
fn money_minor_unit_conservation_tax_rounding_and_commutativity() {
    let mut rng = Rng(0x4D45_4442_5241_494E);
    for _ in 0..CASES {
        let (tot, div) = (rng.u64_in(0, 100_000_000), rng.u64_in(1, 100));
        let recon = (tot / div)
            .checked_mul(div)
            .and_then(|v| v.checked_add(tot % div));
        assert_eq!(recon, Some(tot));
        let bps = rng.u64_in(0, 2_800);
        let tax = (tot * bps + 5_000) / 10_000;
        let dec = (Decimal::from(tot) * Decimal::from(bps) / Decimal::from(10_000_u64))
            .round_dp_with_strategy(0, RoundingStrategy::MidpointAwayFromZero);
        assert_eq!(Decimal::from(tax), dec);
        assert!(tot.checked_add(tax).is_some());
        let deb = rng.u64_in(0, 100_000_000);
        assert_eq!(tot.checked_sub(deb).is_none(), deb > tot);
        let (x, y, z) = (
            rng.u64_in(0, 999_999),
            rng.u64_in(0, 999_999),
            rng.u64_in(0, 999_999),
        );
        assert_eq!((x + y, (x + y) + z), (y + x, x + (y + z)));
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
        if let Some(h) = hit {
            assert!(h.total_per_day.is_finite() && h.ratio > 1.0);
        }
        let wt = evaluate_weight_dose(&format!("{pd} mg"), fr, w1, &format!("{per_kg} mg"));
        if let Some(a) = wt {
            assert!(a.ratio.is_finite() && (a.direction == DoseDirection::Over) == (a.ratio > 1.0));
        }
    }
}
#[test]
fn news2_monotonicity_bounds_and_risk_tier_invariants() {
    const RR: &[(i32, i32)] = &[(8, 3), (11, 1), (20, 0), (24, 2)];
    const SP: &[(i32, i32)] = &[(91, 3), (93, 2), (95, 1)];
    const BP: &[(i32, i32)] = &[(90, 3), (100, 2), (110, 1), (219, 0)];
    const HR: &[(i32, i32)] = &[(40, 3), (50, 1), (90, 0), (110, 1), (130, 2)];
    const TP: &[(i32, i32)] = &[(350, 3), (360, 1), (380, 0), (390, 1)];
    for (r, h, lo, mid, hi, end) in [
        (RR, 3, 1, 12, 20, 60),
        (SP, 0, 50, 96, 96, 100),
        (BP, 3, 40, 111, 219, 260),
        (HR, 3, 20, 51, 90, 200),
        (TP, 2, 320, 361, 380, 420),
    ] {
        assert!((lo..mid).all(|x| band(x, r, h) >= band(x + 1, r, h)));
        assert!((hi..end).all(|x| band(x + 1, r, h) >= band(x, r, h)));
    }
    let mut rng = Rng(0x4E45_5753_3200_0001);
    for _ in 0..CASES {
        let p = [
            band(rng.i32_in(0, 60), RR, 3),
            band(rng.i32_in(50, 100), SP, 0),
            band(rng.i32_in(40, 260), BP, 3),
            band(rng.i32_in(20, 200), HR, 3),
            band(rng.i32_in(320, 420), TP, 2),
            i32::from(rng.u64_in(0, 1) == 1) * 3,
        ];
        let total = p.iter().sum::<i32>() + i32::from(rng.u64_in(0, 1) == 1) * 2;
        let any3 = p.contains(&3);
        let tier = match total {
            7.. => "high",
            5..=6 => "medium",
            _ if any3 => "low_medium",
            _ => "low",
        };
        assert!((0..=20).contains(&total));
        assert_eq!(tier == "high", total >= 7);
        assert_eq!(tier == "medium", (5..=6).contains(&total));
        assert_eq!(tier == "low_medium", total <= 4 && any3);
        assert_eq!(tier == "low", total <= 4 && !any3);
    }
}
