#![cfg(test)]
#![allow(clippy::expect_used, clippy::unwrap_used)]
use super::{
    ClaimsExchange, ClaimsExchangeSpec, ClaimsStandard, CountryExchange, CountryPack,
    DepositDecision, EuComplianceOverlay, LicenceStatus, PackRegistry, RateCardItem,
    check_deposit_allowed, evaluate_licence_status, is_eu_member_state, render_bilingual_rate_card,
    state_licence_rule,
};
use async_trait::async_trait;
use chrono::NaiveDate;

#[derive(Debug)]
struct StubExchange(&'static CountryPack);
#[async_trait]
impl ClaimsExchange for StubExchange {
    fn spec(&self) -> ClaimsExchangeSpec {
        self.0.claims_spec()
    }
    async fn submit_claim(&self, id: &str, _amt: i64) -> Result<String, String> {
        Ok(format!("{}-{id}", self.0.code))
    }
}
impl CountryExchange for StubExchange {
    fn country_code(&self) -> &'static str {
        self.0.code
    }
    fn claims_spec(&self) -> ClaimsExchangeSpec {
        self.0.claims_spec()
    }
    fn validate_health_id(&self, id: &str) -> Result<(), String> {
        id.trim().is_empty().then(|| "e".into()).map_or(Ok(()), Err)
    }
}

#[test]
fn india_golden_and_all_21_target_packs() {
    let reg = PackRegistry::new();
    let p = reg.get("IN").expect("IN");
    assert!(p.currency_code == "INR" && p.currency_symbol == "₹" && p.currency_minor_units == 2);
    assert!(p.timezone == "Asia/Kolkata" && p.health_id_system == "ABHA");
    assert!(p.claims_standard == ClaimsStandard::Nhcx && p.secondary_languages.contains(&"hi"));
    assert!(p.eu_overlay().is_none() && reg.all().len() == 22);
    let codes = "IN,AE,SA,OM,QA,BH,KW,BD,LK,NP,ID,PH,MY,KE,NG,SG,AU,GB,DE,FR,CA,US";
    for c in codes.split(',') {
        let pack = reg.get(c).expect(c);
        assert!(pack.code == c && !pack.timezone.is_empty() && !pack.privacy_law.is_empty());
    }
    for c in ["OM", "BH", "KW"] {
        assert_eq!(reg.get(c).unwrap().currency_minor_units, 3);
    }
}

#[tokio::test]
async fn eu_overlay_exchange_and_statutory_guards() {
    let reg = PackRegistry::new();
    for eu in ["DE", "FR"] {
        let ov = reg.get(eu).unwrap().eu_overlay().expect(eu);
        assert!(ov.ehds_required && ov.exchange_format == "EEHRxF" && ov.mdr_ivdr_traceability);
        assert!(ov.eu_ai_act_high_risk_logging && ov.nis2_incident_report_hours == 24);
    }
    assert!(is_eu_member_state("NL") && EuComplianceOverlay::for_country("ES").is_some());
    assert!(
        ["IN", "US", "GB", "AE", "SG"]
            .iter()
            .all(|c| !is_eu_member_state(c))
    );
    let mal = ClaimsStandard::Malaffi.spec("AE");
    assert!(mal.protocol.contains("Malaffi"));
    assert_eq!(ClaimsStandard::Nphies.spec("SA").country_code, "SA");
    assert_eq!(ClaimsStandard::X12_837.spec("US").country_code, "US");
    let ex = StubExchange(reg.get("IN").unwrap());
    assert!(ex.country_code() == "IN" && ex.spec().standard == ClaimsStandard::Nhcx);
    assert!(ex.validate_health_id("12-3456").is_ok() && ex.validate_health_id(" ").is_err());
    assert_eq!(ex.submit_claim("CLM-1", 50_000).await.unwrap(), "IN-CLM-1");
    let dep = check_deposit_allowed;
    for c in ["IN", "US"] {
        let p = reg.get(c).unwrap();
        assert!(matches!(dep(true, false, p), DepositDecision::Blocked(_, s) if !s.is_empty()));
        assert_eq!(dep(true, true, p), DepositDecision::Allowed);
        assert_eq!(dep(false, false, p), DepositDecision::Allowed);
    }
    let st = "KA,MH,TN,DL,TS,GJ,KL";
    assert!(st.split(',').all(|s| state_licence_rule(s).is_some()));
    let dt = |y, m, day| NaiveDate::from_ymd_opt(y, m, day).unwrap();
    let ev = |y, m, day| evaluate_licence_status(dt(2026, 6, 30), dt(y, m, day), 90);
    assert!(ev(2026, 3, 1) == LicenceStatus::Valid && ev(2026, 7, 1) == LicenceStatus::Expired);
    assert_eq!(ev(2026, 4, 1), LicenceStatus::ExpiringSoon);
    let items = [RateCardItem {
        code: "OPD".into(),
        primary_label: "Consult".into(),
        local_label: "परामर्श".into(),
        amount_minor: 50_000,
    }];
    let rc = render_bilingual_rate_card;
    let in_row = &rc(&items, reg.get("IN").unwrap())[0];
    assert!(in_row.primary_language == "en" && in_row.local_language == "hi");
    assert_eq!(in_row.formatted_amount, "₹ 500.00");
    let om_row = &rc(&items, reg.get("OM").unwrap())[0];
    assert_eq!(om_row.formatted_amount, "OMR 50.000");
}
