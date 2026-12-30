//! IPD surgical/maternity package inclusions, exclusions, and live variance engine (`MB-280`).
//!
//! Classifies posted inpatient charges into `within_package`, `package_exclusion`, or
//! `consumable_overage`, tracks real-time margin against package price, and raises an
//! overrun alert once actual cost reaches 85% of package revenue.

use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

/// Overrun alert threshold (85% of fixed package price).
const OVERRUN_ALERT_PCT: i64 = 85;

/// Definition of an inpatient fixed-price surgical or maternity package.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IpdPackageSpec {
    pub package_price: Decimal,
    pub included_room_category: String,
    pub included_los_days: u32,
    pub included_consumables_cap: Decimal,
    /// Charge groups always billed extra above the package (e.g. `implants`, `blood_bank`).
    pub excluded_groups: Vec<String>,
}

/// One posted inpatient service/consumable/bed line evaluated against the package.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostedPackageLine {
    pub code: String,
    pub charge_group: String,
    pub amount: Decimal,
    pub is_consumable: bool,
}

/// Billing disposition of a line under an IPD package.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PackageLineDisposition {
    WithinPackage,
    PackageExclusion,
    ConsumableOverage,
}

/// Evaluated line with incremental patient-billable amount.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClassifiedPackageLine {
    pub code: String,
    pub disposition: PackageLineDisposition,
    pub actual_cost: Decimal,
    pub billable_extra: Decimal,
}

/// Live variance & margin summary for an IPD package admission.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PackageVarianceReport {
    pub package_price: Decimal,
    pub actual_internal_cost: Decimal,
    pub billable_exclusions_total: Decimal,
    pub patient_billable_total: Decimal,
    pub package_margin: Decimal,
    pub extra_los_days: u32,
    pub cost_overrun_alert: bool,
    pub lines: Vec<ClassifiedPackageLine>,
}

/// Classifies a single posted line against package exclusions and consumable cap.
fn classify_line(
    spec: &IpdPackageSpec,
    line: &PostedPackageLine,
    consumable_used: &mut Decimal,
) -> (PackageLineDisposition, Decimal) {
    let is_excluded = spec
        .excluded_groups
        .iter()
        .any(|g| g.trim().eq_ignore_ascii_case(line.charge_group.trim()));
    if is_excluded {
        return (PackageLineDisposition::PackageExclusion, line.amount);
    }
    if !line.is_consumable {
        return (PackageLineDisposition::WithinPackage, Decimal::ZERO);
    }
    let prev = *consumable_used;
    *consumable_used += line.amount;
    let overage = (*consumable_used - spec.included_consumables_cap).max(Decimal::ZERO)
        - (prev - spec.included_consumables_cap).max(Decimal::ZERO);
    if overage > Decimal::ZERO {
        (PackageLineDisposition::ConsumableOverage, overage)
    } else {
        (PackageLineDisposition::WithinPackage, Decimal::ZERO)
    }
}

/// Evaluates posted inpatient charges and length of stay against an IPD package spec.
#[must_use]
pub fn evaluate_package_variance(
    spec: &IpdPackageSpec,
    posted: &[PostedPackageLine],
    actual_los_days: u32,
) -> PackageVarianceReport {
    let mut consumable_used = Decimal::ZERO;
    let mut actual_internal_cost = Decimal::ZERO;
    let mut billable_exclusions_total = Decimal::ZERO;
    let mut lines = Vec::with_capacity(posted.len());

    for line in posted {
        let (disposition, billable_extra) = classify_line(spec, line, &mut consumable_used);
        if disposition != PackageLineDisposition::PackageExclusion {
            actual_internal_cost += line.amount - billable_extra;
        }
        billable_exclusions_total += billable_extra;
        lines.push(ClassifiedPackageLine {
            code: line.code.clone(),
            disposition,
            actual_cost: line.amount,
            billable_extra,
        });
    }

    let threshold = (spec.package_price * Decimal::from(OVERRUN_ALERT_PCT)) / Decimal::from(100);
    PackageVarianceReport {
        package_price: spec.package_price,
        actual_internal_cost,
        billable_exclusions_total,
        patient_billable_total: spec.package_price + billable_exclusions_total,
        package_margin: spec.package_price - actual_internal_cost,
        extra_los_days: actual_los_days.saturating_sub(spec.included_los_days),
        cost_overrun_alert: actual_internal_cost >= threshold,
        lines,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        IpdPackageSpec, PackageLineDisposition, PostedPackageLine, evaluate_package_variance,
    };
    use rust_decimal::Decimal;
    use std::str::FromStr;

    /// Helper to parse decimal literals in package variance tests.
    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap_or(Decimal::ZERO)
    }

    /// Classifies exclusions, consumable cap overages, and triggers the 85% overrun alert.
    #[test]
    fn evaluates_exclusions_consumable_cap_and_overrun_alert() {
        let spec = IpdPackageSpec {
            package_price: dec("100000"),
            included_room_category: "semi_private".into(),
            included_los_days: 3,
            included_consumables_cap: dec("15000"),
            excluded_groups: vec!["implants".into(), "blood_bank".into()],
        };
        let posted = vec![
            PostedPackageLine {
                code: "OT-KNEE".into(),
                charge_group: "ot".into(),
                amount: dec("72000"),
                is_consumable: false,
            },
            PostedPackageLine {
                code: "CONS-1".into(),
                charge_group: "consumables".into(),
                amount: dec("18000"),
                is_consumable: true,
            },
            PostedPackageLine {
                code: "IMP-STENT".into(),
                charge_group: "implants".into(),
                amount: dec("45000"),
                is_consumable: false,
            },
        ];

        let report = evaluate_package_variance(&spec, &posted, 5);
        assert_eq!(report.extra_los_days, 2);
        // 72,000 OT + 15,000 capped consumables = 87,000 internal cost (>= 85% of 100,000)
        assert_eq!(report.actual_internal_cost, dec("87000"));
        assert!(report.cost_overrun_alert);
        // 3,000 consumable overage + 45,000 excluded implant = 48,000 extra
        assert_eq!(report.billable_exclusions_total, dec("48000"));
        assert_eq!(report.patient_billable_total, dec("148000"));
        assert_eq!(report.package_margin, dec("13000"));
        assert_eq!(
            report.lines[0].disposition,
            PackageLineDisposition::WithinPackage
        );
        assert_eq!(
            report.lines[1].disposition,
            PackageLineDisposition::ConsumableOverage
        );
        assert_eq!(
            report.lines[2].disposition,
            PackageLineDisposition::PackageExclusion
        );
    }
}
