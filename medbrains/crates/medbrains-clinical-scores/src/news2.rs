//! NEWS2 (National Early Warning Score 2, RCP 2017) — aggregate physiological score for detecting
//! acutely deteriorating patients. Computed server-side from the bedside parameters so the score and
//! its escalation band are authoritative and can't be mis-added at the bedside. A single parameter
//! scoring 3, or an aggregate >= 5, triggers escalation. NABH/IPSG deterioration-detection tool.

use axum::{Extension, Json, extract::State};
use medbrains_core::permissions;
use serde::{Deserialize, Serialize};

use medbrains_server_core::{
    error::AppError, middleware::auth::Claims, middleware::authorization::require_permission,
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct News2Request {
    pub respiratory_rate: i32,
    pub spo2: i32,
    #[serde(default)]
    pub on_oxygen: bool,
    pub temperature: f64,
    pub systolic_bp: i32,
    pub pulse: i32,
    /// ACVPU: true when the patient is anything other than Alert (Confusion/Voice/Pain/Unresponsive).
    #[serde(default)]
    pub confused_or_worse: bool,
}

#[derive(Debug, Serialize)]
pub struct News2Result {
    pub total: i32,
    pub respiratory_rate: i32,
    pub spo2: i32,
    pub supplemental_o2: i32,
    pub temperature: i32,
    pub systolic_bp: i32,
    pub pulse: i32,
    pub consciousness: i32,
    /// True when any single parameter scored 3 — escalate even at a low aggregate.
    pub any_param_three: bool,
    pub risk: &'static str,
    pub response: &'static str,
}

fn score_resp_rate(rr: i32) -> i32 {
    match rr {
        ..=8 => 3,
        9..=11 => 1,
        12..=20 => 0,
        21..=24 => 2,
        _ => 3,
    }
}

fn score_spo2(spo2: i32) -> i32 {
    match spo2 {
        ..=91 => 3,
        92..=93 => 2,
        94..=95 => 1,
        _ => 0,
    }
}

fn score_temp(t: f64) -> i32 {
    if t <= 35.0 {
        3
    } else if t <= 36.0 {
        1
    } else if t <= 38.0 {
        0
    } else if t <= 39.0 {
        1
    } else {
        2
    }
}

fn score_sbp(sbp: i32) -> i32 {
    match sbp {
        ..=90 => 3,
        91..=100 => 2,
        101..=110 => 1,
        111..=219 => 0,
        _ => 3,
    }
}

fn score_pulse(p: i32) -> i32 {
    match p {
        ..=40 => 3,
        41..=50 => 1,
        51..=90 => 0,
        91..=110 => 1,
        111..=130 => 2,
        _ => 3,
    }
}

pub fn compute_news2(r: &News2Request) -> News2Result {
    let respiratory_rate = score_resp_rate(r.respiratory_rate);
    let spo2 = score_spo2(r.spo2);
    let supplemental_o2 = i32::from(r.on_oxygen) * 2;
    let temperature = score_temp(r.temperature);
    let systolic_bp = score_sbp(r.systolic_bp);
    let pulse = score_pulse(r.pulse);
    let consciousness = if r.confused_or_worse { 3 } else { 0 };
    let total = respiratory_rate
        + spo2
        + supplemental_o2
        + temperature
        + systolic_bp
        + pulse
        + consciousness;
    let any_param_three = [
        respiratory_rate,
        spo2,
        temperature,
        systolic_bp,
        pulse,
        consciousness,
    ]
    .contains(&3);

    let (risk, response) = if total >= 7 {
        (
            "high",
            "Emergency — continuous monitoring and immediate emergency clinical assessment (consider critical care).",
        )
    } else if total >= 5 {
        (
            "medium",
            "Urgent — at least hourly monitoring and urgent review by a clinician competent to assess acute illness.",
        )
    } else if any_param_three {
        (
            "low-medium",
            "Increased — hourly monitoring and review by a registered nurse; escalate if concerned.",
        )
    } else {
        (
            "low",
            "Routine — 4-to-6-hourly monitoring; continue standard observations.",
        )
    };

    News2Result {
        total,
        respiratory_rate,
        spo2,
        supplemental_o2,
        temperature,
        systolic_bp,
        pulse,
        consciousness,
        any_param_three,
        risk,
        response,
    }
}

/// `POST /api/clinical/news2` — compute the NEWS2 score + escalation band from bedside parameters.
pub async fn news2_score(
    State(_state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<News2Request>,
) -> Result<Json<News2Result>, AppError> {
    require_permission(&claims, permissions::ipd::nursing_assessment::LIST)?;
    Ok(Json(compute_news2(&body)))
}

#[cfg(test)]
mod tests {
    use super::{News2Request, compute_news2};

    fn normal() -> News2Request {
        News2Request {
            respiratory_rate: 16,
            spo2: 98,
            on_oxygen: false,
            temperature: 37.0,
            systolic_bp: 120,
            pulse: 70,
            confused_or_worse: false,
        }
    }

    #[test]
    fn normal_is_zero_low() {
        let r = compute_news2(&normal());
        assert_eq!(r.total, 0);
        assert_eq!(r.risk, "low");
    }

    #[test]
    fn single_param_three_flags_low_medium() {
        let mut req = normal();
        req.respiratory_rate = 26; // scores 3
        let r = compute_news2(&req);
        assert_eq!(r.total, 3);
        assert!(r.any_param_three);
        assert_eq!(r.risk, "low-medium");
    }

    #[test]
    fn deteriorating_is_high() {
        let req = News2Request {
            respiratory_rate: 26,    // 3
            spo2: 91,                // 3
            on_oxygen: true,         // 2
            temperature: 39.5,       // 2
            systolic_bp: 88,         // 3
            pulse: 135,              // 3
            confused_or_worse: true, // 3
        };
        let r = compute_news2(&req);
        assert_eq!(r.total, 19);
        assert_eq!(r.risk, "high");
    }
}

#[cfg(test)]
mod properties {
    use super::{
        News2Request, compute_news2, score_pulse, score_resp_rate, score_sbp, score_spo2,
        score_temp,
    };
    use proptest::prelude::{Strategy, any, prop_assert, prop_assert_eq};

    /// Bedside readings across and beyond every NEWS2 band, including impossible ones.
    fn reading() -> impl Strategy<Value = News2Request> {
        (
            0..80_i32,
            50..=100_i32,
            any::<bool>(),
            300..=430_i32,
            40..300_i32,
            10..260_i32,
            any::<bool>(),
        )
            .prop_map(
                |(rr, spo2, o2, temp_tenths, sbp, pulse, acvpu)| News2Request {
                    respiratory_rate: rr,
                    spo2,
                    on_oxygen: o2,
                    temperature: f64::from(temp_tenths) / 10.0,
                    systolic_bp: sbp,
                    pulse,
                    confused_or_worse: acvpu,
                },
            )
    }

    /// For two readings on the same side of `normal`, the one further away scores no less.
    fn worsens_away<T: PartialOrd + Copy>(score: fn(T) -> i32, normal: T, lo: T, hi: T) -> bool {
        if lo >= normal {
            score(lo) <= score(hi)
        } else if hi <= normal {
            score(lo) >= score(hi)
        } else {
            true
        }
    }

    /// The escalation bands in order, lowest first.
    fn rank(risk: &str) -> Option<usize> {
        ["low", "low-medium", "medium", "high"]
            .iter()
            .position(|b| *b == risk)
    }

    proptest::proptest! {
        /// Every reading lands in exactly one known band, each parameter scores 0 to 3, and
        /// the total is the sum of the parameter scores.
        #[test]
        fn every_reading_has_one_band_and_adds_up(r in reading()) {
            let s = compute_news2(&r);
            prop_assert!(rank(s.risk).is_some(), "unknown band {}", s.risk);
            let parts = [s.respiratory_rate, s.spo2, s.supplemental_o2, s.temperature, s.systolic_bp, s.pulse, s.consciousness];
            prop_assert!(parts.iter().all(|p| (0..=3).contains(p)));
            prop_assert_eq!(s.total, parts.iter().sum::<i32>());
        }

        /// A sicker patient never lands in a lower band: a higher total, with a single-3
        /// parameter whenever the other has one, is at least the other's band.
        #[test]
        fn the_band_never_falls_as_the_score_rises(a in reading(), b in reading()) {
            let (a, b) = (compute_news2(&a), compute_news2(&b));
            if a.total <= b.total && (!a.any_param_three || b.any_param_three) {
                prop_assert!(rank(a.risk) <= rank(b.risk), "{} {} vs {} {}", a.total, a.risk, b.total, b.risk);
            }
        }

        /// Each parameter's score only grows moving away from its normal range. Pairs are drawn
        /// within each parameter's clinical span so the band edges are hit often.
        #[test]
        fn each_parameter_worsens_away_from_normal(
            rr in (0..40_i32, 0..40_i32),
            sbp in (50..250_i32, 50..250_i32),
            pulse in (20..160_i32, 20..160_i32),
            spo2 in (80..=100_i32, 80..=100_i32),
            temp in (300..=420_i32, 300..=420_i32),
        ) {
            let pair = |(x, y): (i32, i32)| (x.min(y), x.max(y));
            let ((rl, rh), (sl, sh), (pl, ph), (ol, oh), (tl, th)) = (pair(rr), pair(sbp), pair(pulse), pair(spo2), pair(temp));
            prop_assert!(worsens_away(score_resp_rate, 16, rl, rh));
            prop_assert!(worsens_away(score_sbp, 150, sl, sh));
            prop_assert!(worsens_away(score_pulse, 70, pl, ph));
            prop_assert!(worsens_away(score_spo2, 101, ol, oh));
            let celsius = |tenths: i32| f64::from(tenths) / 10.0;
            prop_assert!(worsens_away(score_temp, 37.0, celsius(tl), celsius(th)));
        }
    }
}
