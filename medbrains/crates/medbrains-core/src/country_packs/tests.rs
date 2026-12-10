#![cfg(test)]
#![allow(clippy::expect_used, clippy::unwrap_used, clippy::wildcard_imports)]
use super::*;
use async_trait::async_trait;
use chrono::NaiveDate;

#[derive(Debug)]
struct Stub(&'static CountryPack);
#[async_trait]
impl ClaimsExchange for Stub {
    fn spec(&self) -> ClaimsExchangeSpec {
        self.0.claims_spec()
    }
    async fn submit_claim(&self, id: &str, _: i64) -> Result<String, String> {
        Ok(format!("{}-{id}", self.0.code))
    }
}
impl CountryExchange for Stub {
    fn country_code(&self) -> &'static str {
        self.0.code
    }
    fn claims_spec(&self) -> ClaimsExchangeSpec {
        self.0.claims_spec()
    }
    fn validate_health_id(&self, s: &str) -> Result<(), String> {
        if s.trim().is_empty() {
            Err("e".into())
        } else {
            Ok(())
        }
    }
}

#[test]
fn india_golden_and_all_21_target_packs() {
    let reg = PackRegistry::new();
    let p = reg.get("IN").expect("IN");
    assert!(p.currency_code == "INR" && p.currency_symbol == "₹" && p.currency_minor_units == 2);
    assert!(p.timezone == "Asia/Kolkata" && p.health_id_system == "ABHA");
    assert!(p.claims_standard == ClaimsStandard::Nhcx && p.eu_overlay().is_none());
    assert_eq!(reg.all().len(), 22);
    let all = "IN,AE,SA,OM,QA,BH,KW,BD,LK,NP,ID,PH,MY,KE,NG,SG,AU,GB,DE,FR,CA,US";
    for c in all.split(',') {
        let pk = reg.get(c).expect(c);
        assert!(pk.code == c && !pk.timezone.is_empty());
    }
    assert!(
        ["OM", "BH", "KW"]
            .iter()
            .all(|c| reg.get(c).unwrap().currency_minor_units == 3)
    );
}

#[tokio::test]
async fn eu_overlay_exchange_and_statutory_guards() {
    let reg = PackRegistry::new();
    let de = reg.get("DE").unwrap().eu_overlay().expect("DE");
    let fr = reg.get("FR").unwrap().eu_overlay().expect("FR");
    assert!(de.ehds_required && fr.ehds_required && de.nis2_incident_report_hours == 24);
    assert!(is_eu_member_state("NL") && !is_eu_member_state("IN"));
    assert_eq!(ClaimsStandard::Nphies.spec("SA").country_code, "SA");
    let in_p = reg.get("IN").unwrap();
    let ex = Stub(in_p);
    assert!(ex.country_code() == "IN" && ex.validate_health_id("12").is_ok());
    assert!(ex.validate_health_id(" ").is_err());
    assert_eq!(ex.submit_claim("C1", 50_000).await.unwrap(), "IN-C1");
    let dep = check_deposit_allowed;
    assert!(matches!(
        dep(true, false, in_p),
        DepositDecision::Blocked(_, _)
    ));
    assert_eq!(dep(true, true, in_p), DepositDecision::Allowed);
    let mut nm = in_p.clone();
    nm.emergency_stabilization_mandate = None;
    assert_eq!(dep(true, false, &nm), DepositDecision::Unknown);
    assert!(
        "KA,MH,TN,DL,TS,GJ,KL"
            .split(',')
            .all(|s| state_licence_rule(s).is_some())
    );
    let dt = |y, m, d| NaiveDate::from_ymd_opt(y, m, d).unwrap();
    let ev = |y, m, d| evaluate_licence_status(dt(2026, 6, 30), dt(y, m, d), 90);
    assert!(ev(2026, 3, 1) == LicenceStatus::Valid && ev(2026, 7, 1) == LicenceStatus::Expired);
    assert_eq!(ev(2026, 4, 1), LicenceStatus::ExpiringSoon);
    let it = [RateCardItem {
        code: "OPD".into(),
        primary_label: "Consult".into(),
        local_label: "परामर्श".into(),
        amount_minor: 50_000,
    }];
    let rc = render_bilingual_rate_card;
    assert_eq!(rc(&it, in_p)[0].formatted_amount, "₹ 500.00");
    assert_eq!(
        rc(&it, reg.get("OM").unwrap())[0].formatted_amount,
        "OMR 50.000"
    );
}
