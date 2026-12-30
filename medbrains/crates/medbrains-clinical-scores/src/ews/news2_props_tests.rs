#![cfg(test)]
//! Deterministic seeded-PRNG property tests (10,000 cases) exercising production
//! `ews::news2_table` and `news2::compute_news2` scoring invariants (MB-172, MB-45).

use super::Band;
use super::news2_table::{band, pulse, respiration, spo2_scale1, systolic, temperature};
use crate::news2::{News2Request, compute_news2};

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
    /// Returns a signed integer uniformly in `[lo, hi]`.
    fn i32_in(&mut self, lo: i32, hi: i32) -> i32 {
        (i64::from(lo) + self.u64_in(0, (hi - lo) as u64).cast_signed()) as i32
    }
}
/// Monotonicity check row: `(scorer, lo, mid, hi, end)`.
type ScoreRow = (fn(i32) -> i32, i32, i32, i32, i32);

#[test]
fn news2_production_monotonicity_bounds_and_tier_agreement() {
    let table: [ScoreRow; 5] = [
        (respiration, 1, 12, 20, 60),
        (spo2_scale1, 50, 96, 96, 100),
        (systolic, 40, 111, 219, 260),
        (pulse, 20, 51, 90, 200),
        (temperature, 320, 361, 380, 420),
    ];
    for (f, lo, mid, hi, end) in table {
        assert!((lo..mid).all(|v| f(v) >= f(v + 1)) && (hi..end).all(|v| f(v + 1) >= f(v)));
    }
    let mut rng = Rng(0x4E45_5753_3200_0001);
    for _ in 0..CASES {
        let (rr, sp, sbp) = (rng.i32_in(0, 60), rng.i32_in(50, 100), rng.i32_in(40, 260));
        let (hr, t10) = (rng.i32_in(20, 200), rng.i32_in(320, 420));
        let (o2, cvpu) = (rng.u64_in(0, 1) == 1, rng.u64_in(0, 1) == 1);
        let res = compute_news2(&News2Request {
            respiratory_rate: rr,
            spo2: sp,
            on_oxygen: o2,
            temperature: f64::from(t10) / 10.0,
            systolic_bp: sbp,
            pulse: hr,
            confused_or_worse: cvpu,
        });
        let exp = respiration(rr)
            + spo2_scale1(sp)
            + systolic(sbp)
            + pulse(hr)
            + temperature(t10)
            + i32::from(o2) * 2
            + i32::from(cvpu) * 3;
        assert!((0..=20).contains(&res.total) && res.total == exp);
        let want = match band(res.total, res.any_param_three) {
            Band::Emergency => "high",
            Band::Urgent => "medium",
            Band::LowMedium => "low-medium",
            Band::Routine | Band::Low => "low",
        };
        assert_eq!(res.risk, want);
    }
}
