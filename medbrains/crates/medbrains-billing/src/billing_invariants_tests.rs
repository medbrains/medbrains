#![cfg(test)]
//! Pure billing and insurance invariant tests.
use crate::journal_rules::{JournalLineError as JErr, check_journal_lines};
use crate::payer_split::{Line, Payer, Rule, Terms, split};
use crate::preauth_alert_settings::read_threshold;
use crate::room_limit::{
    package_variance as pv, room_tier_pricing as rtp, scheme_tariffs as st, validated,
};
use medbrains_server_core::error::AppError;
use rust_decimal::Decimal;
use serde_json::{Value, from_str, json};
use std::str::FromStr;
use uuid::Uuid;
type Res = Result<(), Box<dyn std::error::Error>>;
/// Parses a decimal literal, propagating parse failures instead of falling back.
fn d(raw: &str) -> Result<Decimal, rust_decimal::Error> {
    Decimal::from_str(raw)
}
/// Builds a bill line fixture for payer-split tests.
fn line(desc: &str, code: &str, total: &str) -> Result<Line, rust_decimal::Error> {
    Ok(Line {
        id: Uuid::new_v4(),
        description: desc.into(),
        charge_code: code.into(),
        category: None,
        total: d(total)?,
        payer: None,
        payer_reason: None,
    })
}
/// `room_limit::validated` accepts unset limits and rounds positive bounds to two places.
#[test]
fn room_limit_accepts_and_rounds_bounds() -> Res {
    assert!(matches!(validated(&from_str("{}")?), Ok((None, None))));
    let j = r#"{"room_rent_limit_per_day":"5000.004","room_rent_limit_percent":"100.00"}"#;
    let ok = validated(&from_str(j)?);
    assert!(matches!(ok, Ok((Some(x), Some(y))) if x == d("5000.00")? && y == d("100.00")?));
    Ok(())
}
/// `room_limit::validated` rejects zero, negative, underflow, and >100% figures.
#[test]
fn room_limit_rejects_out_of_range() -> Res {
    let raw = r#"{"room_rent_limit_per_day":"0"}|{"room_rent_limit_per_day":"-9"}|{"room_rent_limit_per_day":"0.004"}|{"room_rent_limit_percent":"100.006"}"#;
    for j in raw.split('|') {
        let r = validated(&from_str(j)?);
        assert!(matches!(r, Err(AppError::BadRequest(ref m)) if m.ends_with("outOfRange")));
    }
    Ok(())
}
/// `read_threshold` accepts `[1, 100]` and `null`, flagging out-of-range or malformed `JSON`.
#[test]
fn preauth_threshold_boundaries_and_bad_json() -> Res {
    let rt = |v: &Value| read_threshold(Some(v));
    assert!(!rt(&Value::Null).invalid && rt(&Value::Null).threshold_percent.is_none());
    assert_eq!(rt(&json!(1)).threshold_percent, Some(1.0));
    assert_eq!(rt(&json!("100")).threshold_percent, Some(100.0));
    for raw in ["0.99", "100.01", "\"\"", "\"1.2.3\"", "{}"] {
        let r = rt(&from_str(raw)?);
        assert!(r.invalid && r.threshold_percent.is_none());
    }
    Ok(())
}
/// Room-tier pricing clamps negative multipliers, defaults unknown rooms to 1x, and locks `MRP`.
#[test]
fn room_tier_clamping_and_mrp_exemption() -> Res {
    let j = r#"[{"room_category":"deluxe","default_multiplier":"-0.5","group_overrides":{"  OT ":"1.333"}}]"#;
    let r: Vec<rtp::RoomTierRule> = from_str(j)?;
    let q1 = rtp::resolve_room_tier_price(d("1000")?, "visit", "  DELUXE ", &r);
    let q2 = rtp::resolve_room_tier_price(d("100")?, " ot ", "DELUXE", &r);
    let q3 = rtp::resolve_room_tier_price(d("800")?, "lab", "other", &r);
    assert!(q1.effective_rate == Decimal::ZERO && q2.effective_rate == d("133.30")?);
    assert!(q3.applied_multiplier == Decimal::ONE && rtp::is_mrp_exempt_group("implants"));
    Ok(())
}
/// `IPD` package variance fires at 85%, splits multi-line consumables, and saturates `LOS`.
#[test]
fn package_variance_threshold_and_consumables() -> Res {
    let s = r#"{"package_price":"10000","included_room_category":"general","included_los_days":4,"included_consumables_cap":"1000","excluded_groups":[" Blood_Bank "]}"#;
    let l = r#"[{"code":"C1","charge_group":"c","amount":"600","is_consumable":true},{"code":"C2","charge_group":"c","amount":"700","is_consumable":true},{"code":"OT","charge_group":"ot","amount":"7500","is_consumable":false},{"code":"B","charge_group":"blood_bank","amount":"900","is_consumable":false}]"#;
    let (spec, ls): (pv::IpdPackageSpec, Vec<pv::PostedPackageLine>) = (from_str(s)?, from_str(l)?);
    let low = pv::evaluate_package_variance(&spec, &ls[2..3], 2);
    let rep = pv::evaluate_package_variance(&spec, &ls, 4);
    assert!(!low.cost_overrun_alert && low.extra_los_days == 0);
    assert!(rep.cost_overrun_alert && rep.billable_exclusions_total == d("1200")?);
    let ex = pv::PackageLineDisposition::PackageExclusion;
    assert!(rep.lines[1].billable_extra == d("300")? && rep.lines[3].disposition == ex);
    Ok(())
}
/// Scheme tariff `CSV` skips short rows, defaults bad rates to zero, and falls back without `NABH`.
#[test]
fn scheme_tariff_csv_malformed_and_fallback() -> Res {
    let csv = "\nshort,row\nHBP-1,Cardio,Echo,2000\nHBP-2,Cardio,Angio,bad,10000,15\n";
    let n = st::parse_scheme_tariff_csv(csv, st::GovtSchemeKind::Pmjay, true);
    let non = st::parse_scheme_tariff_csv(csv, st::GovtSchemeKind::Cghs, false);
    assert!(n.len() == 2 && n[0].effective_rate == d("2000.00")?);
    assert!(n[1].effective_rate == d("11500.00")? && non[1].effective_rate == Decimal::ZERO);
    Ok(())
}
/// Multi-procedure payable handles empty inputs, empty policy (100% fallback), and 4+ tiers.
#[test]
fn multi_procedure_empty_policy_and_fourth_tier() -> Res {
    let def = st::MultiProcedurePolicy::default();
    let emp: st::MultiProcedurePolicy = from_str(r#"{"rank_percentages":[]}"#)?;
    let f = st::compute_multi_procedure_payable;
    let four = [d("400")?, d("1000")?, d("4000")?, d("2000")?];
    assert_eq!(f(&[], &def), Decimal::ZERO);
    assert_eq!(f(&[d("1000")?, d("500")?], &emp), d("1500.00")?);
    assert_eq!(f(&four, &def), d("5350.00")?);
    Ok(())
}
/// Payer split uses midpoint-away-from-zero rounding, clamps extremes, and matches trimmed rules.
#[test]
fn payer_split_rounding_extremes_and_rules() -> Res {
    let t = |c: i64, dd: i64| Terms {
        copay_percent: c.into(),
        deductible: dd.into(),
    };
    let ls = [line("Bed", "B1", "333.33")?, line("CBC", "L1", "100.00")?];
    let r = split(&ls, &[], Some(t(15, 10)));
    assert!(r.copay == d("65.00")? && r.third_party_net == d("358.33")?);
    assert_eq!(r.third_party_net + r.patient_total, d("433.33")?);
    let mut f = line("MRI", "R1", "2000")?;
    f.payer = Some(Payer::ThirdParty);
    let sp = split(&[f.clone()], &[], None);
    let ov = split(&[f], &[], Some(t(150, -5)));
    assert!(sp.lines[0].payer == Payer::Patient && ov.copay == d("2000")?);
    assert_eq!(ov.deductible, Decimal::ZERO);
    let rj = r#"[{"match_on":"bad","value":"M1","reason":"x"},{"match_on":"charge_code","value":" m1 ","reason":"Excl"}]"#;
    let rs: Vec<Rule> = from_str(rj)?;
    let m = split(&[line("Item", "M1", "250")?], &rs, Some(Terms::default()));
    assert_eq!(m.lines[0].reason, "Excl");
    Ok(())
}
/// Journal rules report exact 1-based line indices and format every `JournalLineError` variant.
#[test]
fn journal_lines_indices_and_display() {
    let (p, z0, n) = (Decimal::from(100), Decimal::ZERO, Decimal::from(-100));
    let neg = check_journal_lines(&[(p, z0), (z0, n)]);
    let z = check_journal_lines(&[(p, z0), (z0, p), (z0, z0)]);
    assert!(neg == Err(JErr::Negative(2)) && z == Err(JErr::NotOneSided(3)));
    let (e1, e2, e3) = (JErr::TooFewLines, JErr::Negative(2), JErr::NotOneSided(3));
    assert!(e1.to_string().contains("two lines") && e2.to_string().contains("Line 2"));
    assert!(e3.to_string().contains("Line 3"));
}
