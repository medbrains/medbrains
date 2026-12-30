//! Deterministic Holt double-exponential and weighted moving-average hospital demand forecasters.

use chrono::{Duration, NaiveDate};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct OpdQueueForecast {
    pub predicted_wait_mins: u32,
    pub congestion_alert: bool,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct BedOccupancyForecast {
    pub predicted_occupied: u32,
    pub occupancy_pct: u8,
    pub surge_warning: bool,
}
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct StockoutForecast {
    pub avg_daily_usage: f64,
    pub days_of_cover: Option<u32>,
    pub stockout_date: Option<NaiveDate>,
    pub reorder_urgent: bool,
}

/// Computes the next-step Holt linear trend forecast, clamped to finite non-negative values.
fn holt_next(series: &[f64], alpha: f64, beta: f64) -> f64 {
    let mut vals: Vec<f64> = series
        .iter()
        .rev()
        .copied()
        .filter(|v| v.is_finite() && *v >= 0.0)
        .take(168)
        .collect();
    vals.reverse();
    let [first, rest @ ..] = vals.as_slice() else {
        return 0.0;
    };
    let Some(&second) = rest.first() else {
        return *first;
    };
    let (mut lvl, mut trd) = (*first, second - *first);
    for &x in rest {
        let prev = lvl;
        lvl = alpha.mul_add(x, (1.0 - alpha) * (lvl + trd));
        trd = beta.mul_add(lvl - prev, (1.0 - beta) * trd);
    }
    (lvl + trd).max(0.0)
}

/// Predicts next-hour OPD queue wait minutes and flags congestion at >= 45 minutes.
pub fn forecast_opd_wait_mins(hourly_wait_mins: &[f64]) -> OpdQueueForecast {
    let mins = holt_next(hourly_wait_mins, 0.5, 0.3)
        .round()
        .min(f64::from(u32::MAX)) as u32;
    OpdQueueForecast {
        predicted_wait_mins: mins,
        congestion_alert: mins >= 45,
    }
}

/// Predicts 24h IPD bed occupancy percentage and flags a surge warning at >= 85%.
pub fn forecast_bed_occupancy(occupied: &[u32], total_beds: u32) -> BedOccupancyForecast {
    let xs: Vec<f64> = occupied.iter().copied().map(f64::from).collect();
    let raw = holt_next(&xs, 0.45, 0.25).round() as u32;
    let (pred, pct, surge) = if total_beds == 0 {
        (raw, if raw > 0 { 100 } else { 0 }, true)
    } else {
        let p = raw.min(total_beds);
        let pct = ((u64::from(p) * 100) / u64::from(total_beds)).min(100) as u8;
        (p, pct, pct >= 85)
    };
    BedOccupancyForecast {
        predicted_occupied: pred,
        occupancy_pct: pct,
        surge_warning: surge,
    }
}

/// Predicts days of cover and stock-out date using linearly weighted recent daily usage.
pub fn forecast_stockout(
    on_hand: u32,
    usage: &[f64],
    as_of: NaiveDate,
    lead: u32,
) -> StockoutForecast {
    let mut recent: Vec<f64> = usage
        .iter()
        .rev()
        .copied()
        .filter(|v| v.is_finite() && *v >= 0.0)
        .take(90)
        .collect();
    recent.reverse();
    let (ws, wt) = recent
        .iter()
        .enumerate()
        .fold((0.0, 0.0), |(s, t), (i, &v)| {
            (((i + 1) as f64).mul_add(v, s), t + (i + 1) as f64)
        });
    let avg = if wt > 0.0 { ws / wt } else { 0.0 };
    let days = if on_hand == 0 {
        Some(0)
    } else if avg <= 0.0 {
        None
    } else {
        Some((f64::from(on_hand) / avg).floor().min(3650.0) as u32)
    };
    let stockout_date = days.map(|d| as_of + Duration::days(i64::from(d)));
    let reorder_urgent = days.map_or(on_hand == 0, |d| d <= lead);
    StockoutForecast {
        avg_daily_usage: avg,
        days_of_cover: days,
        stockout_date,
        reorder_urgent,
    }
}
