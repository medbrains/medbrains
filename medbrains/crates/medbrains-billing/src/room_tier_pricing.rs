//! Dynamic room-category differential tariff multiplier engine (`MB-276`).
//!
//! Resolves IPD service pricing against the patient's active bed category
//! (e.g. `general` 1.0x, `semi_private` 1.25x, `deluxe` 1.5x, `suite` 2.0x)
//! while hard-locking MRP-regulated pharmacy and consumables at 1.0x.

use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Charge-master groups that are MRP-regulated and never multiplied by room class.
const MRP_EXEMPT_GROUPS: &[&str] = &["pharmacy", "drugs", "consumables", "implants"];

/// Per-room-category tariff rule configured by a hospital.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomTierRule {
    /// Canonical room category key (e.g. `general`, `semi_private`, `private`, `deluxe`, `suite`, `icu`).
    pub room_category: String,
    /// Default multiplier applied to eligible IPD services (e.g. `1.25` for +25%).
    pub default_multiplier: Decimal,
    /// Optional per-charge-group multiplier overrides (`surgeon`, `visit`, `ot`, `lab`, `radiology`).
    #[serde(default)]
    pub group_overrides: HashMap<String, Decimal>,
}

/// Output of resolving a service's rate against an admitted bed category.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RoomTierPriceQuote {
    /// Base charge-master rate before room multiplier.
    pub base_rate: Decimal,
    /// Effective rate after applying the room multiplier.
    pub effective_rate: Decimal,
    /// Applied multiplier (`1.00` when exempt or unconfigured).
    pub applied_multiplier: Decimal,
    /// Room category used for the calculation.
    pub applied_room_category: String,
    /// Reason when multiplier was bypassed (e.g. MRP-regulated pharmacy/consumables).
    pub exempt_reason: Option<String>,
}

/// Returns true when the charge group is MRP-regulated and exempt from room multipliers.
#[must_use]
pub fn is_mrp_exempt_group(charge_group: &str) -> bool {
    let norm = charge_group.trim().to_ascii_lowercase();
    MRP_EXEMPT_GROUPS.iter().any(|g| *g == norm)
}

/// Resolves an IPD service rate from its base rate, charge group, and active bed category.
#[must_use]
pub fn resolve_room_tier_price(
    base_rate: Decimal,
    charge_group: &str,
    active_room_category: &str,
    rules: &[RoomTierRule],
) -> RoomTierPriceQuote {
    let room_norm = active_room_category.trim().to_ascii_lowercase();
    let group_norm = charge_group.trim().to_ascii_lowercase();

    if is_mrp_exempt_group(&group_norm) {
        return RoomTierPriceQuote {
            base_rate,
            effective_rate: base_rate,
            applied_multiplier: Decimal::ONE,
            applied_room_category: room_norm,
            exempt_reason: Some("mrp_regulated_group".to_string()),
        };
    }

    let multiplier = rules
        .iter()
        .find(|r| r.room_category.trim().eq_ignore_ascii_case(&room_norm))
        .map_or(Decimal::ONE, |rule| {
            rule.group_overrides
                .iter()
                .find(|(k, _)| k.trim().eq_ignore_ascii_case(&group_norm))
                .map_or(rule.default_multiplier, |(_, m)| *m)
        })
        .max(Decimal::ZERO);

    let effective_rate = (base_rate * multiplier).round_dp(2); // world-ok: tariff minor-unit rounding
    RoomTierPriceQuote {
        base_rate,
        effective_rate,
        applied_multiplier: multiplier,
        applied_room_category: room_norm,
        exempt_reason: None,
    }
}

/// A bed-stay segment used to prorate charges across room upgrades/downgrades.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BedTransferSegment {
    pub room_category: String,
    pub posted_after_transfer: bool,
}

/// Picks the billing room category for a line posted relative to a bed transfer.
///
/// Charges posted before transfer retain the old category unless retrospective
/// upgrade pricing is explicitly enabled by hospital policy.
#[must_use]
pub fn effective_category_for_transfer<'a>(
    previous_category: &'a str,
    new_category: &'a str,
    posted_after_transfer: bool,
    retrospective_upgrade: bool,
) -> &'a str {
    if posted_after_transfer || retrospective_upgrade {
        new_category
    } else {
        previous_category
    }
}

#[cfg(test)]
mod tests {
    use super::{RoomTierRule, effective_category_for_transfer, resolve_room_tier_price};
    use rust_decimal::Decimal;
    use std::collections::HashMap;
    use std::str::FromStr;

    /// Helper to parse decimal test literals cleanly.
    fn dec(s: &str) -> Decimal {
        Decimal::from_str(s).unwrap_or(Decimal::ZERO)
    }

    /// Standard multi-tier room rules with an OT override for suites.
    fn sample_rules() -> Vec<RoomTierRule> {
        let mut suite_overrides = HashMap::new();
        suite_overrides.insert("ot".to_string(), dec("1.75"));
        vec![
            RoomTierRule {
                room_category: "general".into(),
                default_multiplier: dec("1.00"),
                group_overrides: HashMap::new(),
            },
            RoomTierRule {
                room_category: "deluxe".into(),
                default_multiplier: dec("1.50"),
                group_overrides: HashMap::new(),
            },
            RoomTierRule {
                room_category: "suite".into(),
                default_multiplier: dec("2.00"),
                group_overrides: suite_overrides,
            },
        ]
    }

    /// Applies bed-class multipliers and group overrides accurately.
    #[test]
    fn resolves_room_multipliers_and_group_overrides() {
        let rules = sample_rules();
        let surgeon = resolve_room_tier_price(dec("10000"), "surgeon", "deluxe", &rules);
        assert_eq!(surgeon.effective_rate, dec("15000.00"));
        assert_eq!(surgeon.applied_multiplier, dec("1.50"));

        let ot = resolve_room_tier_price(dec("20000"), "ot", "suite", &rules);
        assert_eq!(ot.effective_rate, dec("35000.00"));
        assert_eq!(ot.applied_multiplier, dec("1.75"));
    }

    /// Keeps pharmacy and consumables locked to 1.0x MRP regardless of suite tier.
    #[test]
    fn mrp_groups_stay_at_one_x_even_in_suite() {
        let rules = sample_rules();
        let drug = resolve_room_tier_price(dec("450"), "pharmacy", "suite", &rules);
        assert_eq!(drug.effective_rate, dec("450"));
        assert_eq!(drug.applied_multiplier, Decimal::ONE);
        assert_eq!(drug.exempt_reason.as_deref(), Some("mrp_regulated_group"));
    }

    /// Bed transfer preserves pre-transfer room tier unless retrospective upgrade is enabled.
    #[test]
    fn bed_transfer_respects_retrospective_flag() {
        assert_eq!(
            effective_category_for_transfer("general", "deluxe", false, false),
            "general"
        );
        assert_eq!(
            effective_category_for_transfer("general", "deluxe", true, false),
            "deluxe"
        );
        assert_eq!(
            effective_category_for_transfer("general", "deluxe", false, true),
            "deluxe"
        );
    }
}
