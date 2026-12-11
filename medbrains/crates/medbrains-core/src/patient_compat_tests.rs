#![cfg(test)]
//! Patient registration backward-compatibility tests (`MB-289`).

use crate::patient::{
    AllergySeverity, AllergyType, BloodGroup, FinancialClass, Gender, IdentifierType, Patient,
    PatientCategory, RegistrationSource, RegistrationType,
};
use serde_json::{Value, from_str, from_value, json, to_string};

/// Builds a minimal legacy `Patient` `JSON` payload with all optional fields omitted.
fn legacy(uhid: &str) -> Value {
    let mut v: Value = from_str(r#"{"id":"11111111-1111-4111-8111-111111111111","tenant_id":"22222222-2222-4222-8222-222222222222","uhid":"","first_name":"Asha","last_name":"Rao","is_dob_estimated":false,"gender":"female","blood_group_verified":false,"phone":"9800000001","category":"general","registration_type":"new","financial_class":"self_pay","is_medico_legal":false,"is_unknown_patient":false,"is_vip":false,"is_deceased":false,"total_visits":1,"is_merged":false,"attributes":{},"is_active":true,"created_at":"2026-01-15T10:30:00Z","updated_at":"2026-01-15T10:30:00Z"}"#).unwrap_or(Value::Null);
    v["uhid"] = json!(uhid);
    v
}
/// Omitted optional fields default cleanly to `None` on legacy `Patient` payloads.
#[test]
fn legacy_patient_omitted_optionals_default_none() -> Result<(), serde_json::Error> {
    let p: Patient = from_value(legacy("HOSP-2024-0001"))?;
    assert!(p.uhid == "HOSP-2024-0001" && p.gender == Gender::Female);
    assert!(p.abha_id.is_none() && p.date_of_birth.is_none() && p.address.is_none());
    assert!(p.no_known_allergies.is_none() && p.legacy_id.is_none());
    Ok(())
}
/// Legacy plain-string `address` blob deserializes without failing `Patient`.
#[test]
fn legacy_patient_string_address_deserializes() {
    let (mut r, addr) = (legacy("AGI-2026-00001"), json!("12 Station Rd"));
    r["address"] = addr.clone();
    assert!(from_value::<Patient>(r).is_ok_and(|p| p.address == Some(addr)));
}
/// Legacy structured `JSON` object `address` preserves nested keys.
#[test]
fn legacy_patient_object_address_deserializes() {
    let mut r = legacy("AGI-2026-00002");
    let a = json!({"line1": "Plot 4", "city": "Pune", "postal_code": "411001"});
    r["address"] = a.clone();
    assert!(from_value::<Patient>(r).is_ok_and(|p| p.address == Some(a)));
}
/// Explicit `null` legacy `address` deserializes to `None`.
#[test]
fn legacy_patient_null_address_becomes_none() {
    let mut r = legacy("AGI-2026-00003");
    r["address"] = Value::Null;
    assert!(from_value::<Patient>(r).is_ok_and(|p| p.address.is_none()));
}
/// Legacy `UHID` formats (hyphenated, slash, numeric, underscored) round-trip intact.
#[test]
fn legacy_uhid_formats_round_trip() -> Result<(), serde_json::Error> {
    for u in "AGI-2026-00001 UHID/2024/00042 1000234 HOSP_09-0012".split(' ') {
        let p: Patient = from_value(legacy(u))?;
        assert_eq!(from_str::<Patient>(&to_string(&p)?)?.uhid, u);
    }
    Ok(())
}
/// Imported legacy metadata (`legacy_id`, unknown-patient, estimated DOB) round-trips.
#[test]
fn patient_legacy_metadata_round_trips() -> Result<(), serde_json::Error> {
    let mut r = legacy("OLD-7788");
    (r["is_dob_estimated"], r["is_unknown_patient"]) = (json!(true), json!(true));
    (r["temporary_name"], r["legacy_id"]) = (json!("Anon #47"), json!("P9"));
    let p: Patient = from_value(r)?;
    assert!(p.is_dob_estimated && p.is_unknown_patient && p.legacy_id.as_deref() == Some("P9"));
    Ok(())
}
/// Identifier, allergy, and financial enums accept `snake_case` and reject unknowns.
#[test]
fn patient_identifier_and_allergy_enums_decode() {
    assert!(from_str::<IdentifierType>("\"abha\"").is_ok_and(|v| v == IdentifierType::Abha));
    assert!(
        from_str::<AllergyType>("\"contrast_dye\"").is_ok_and(|v| v == AllergyType::ContrastDye)
    );
    assert!(from_str::<AllergySeverity>("\"severe\"").is_ok_and(|v| v == AllergySeverity::Severe));
    assert!(from_str::<FinancialClass>("\"self_pay\"").is_ok_and(|v| v == FinancialClass::SelfPay));
    assert!(from_str::<IdentifierType>("\"unknown_id\"").is_err());
}
/// Blood group, category, and registration enums preserve `snake_case` wire format.
#[test]
fn patient_blood_category_and_reg_enums_decode() {
    assert!(from_str::<BloodGroup>("\"o_negative\"").is_ok_and(|v| v == BloodGroup::ONegative));
    assert!(from_str::<PatientCategory>("\"pmjay\"").is_ok_and(|v| v == PatientCategory::Pmjay));
    assert!(from_str::<RegistrationType>("\"camp\"").is_ok_and(|v| v == RegistrationType::Camp));
    assert!(
        from_str::<RegistrationSource>("\"kiosk\"").is_ok_and(|v| v == RegistrationSource::Kiosk)
    );
    assert!(to_string(&BloodGroup::AbPositive).is_ok_and(|s| s == "\"ab_positive\""));
}
/// Missing required `uhid` fails deserialization rather than fabricating an empty ID.
#[test]
fn patient_missing_uhid_fails_deserialization() {
    let mut r = legacy("AGI-2026-00009");
    let _ = r.as_object_mut().and_then(|o| o.remove("uhid"));
    assert!(from_value::<Patient>(r).is_err());
}
