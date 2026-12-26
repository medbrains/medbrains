#![cfg(test)]

use medbrains_server_core::error::AppError;
use serde_json::json;

use super::{
    PublicDoctorProfile as Profile, PublicDoctorsQuery as Query, build_directory_response as run,
    haversine_km, sanitize_clinic_profile as sanitize,
};

/// Builds a synthetic public clinic profile for directory tests.
fn mk(code: &str, name: &str, reg: Option<&str>, xy: Option<(f64, f64)>) -> Profile {
    let mut p = Profile::default();
    (p.code, p.name, p.reg_number) = (code.into(), name.into(), reg.map(Into::into));
    (p.specialty, p.city) = (Some("Cardiology".into()), Some("Colombo".into()));
    (p.locality, p.lat, p.lng) = (Some("Colpetty".into()), xy.map(|v| v.0), xy.map(|v| v.1));
    p
}

/// Evaluates `build_directory_response` with a customized query into `(total, seo, codes)`.
fn eval(
    list: Vec<Profile>,
    set: impl FnOnce(&mut Query),
) -> Result<(usize, bool, Vec<String>), AppError> {
    let mut q = Query::default();
    set(&mut q);
    let r = run(list, &q)?;
    let codes = r.doctors.into_iter().map(|d| d.code).collect();
    Ok((r.total, r.locality_seo_indexable, codes))
}

/// Verifies Haversine geodesic distance and radius/limit clamping bounds.
#[test]
fn haversine_and_bounds() {
    assert!(haversine_km(6.9271, 79.8612, 6.9271, 79.8612).abs() < 1e-9);
    assert!((92.0..=98.0).contains(&haversine_km(6.9271, 79.8612, 7.2906, 80.6337)));
    let anti = haversine_km(0.0, 0.0, 0.0, 180.0);
    assert!(anti.is_finite() && (20_000.0..=20_030.0).contains(&anti));
    let many: Vec<_> = (0..120)
        .map(|i| mk(&format!("c{i}"), "C", None, None))
        .collect();
    let cap = eval(many, |q| q.limit = Some(500))
        .ok()
        .map(|(t, _, c)| (t, c.len()));
    assert_eq!(cap, Some((120, 100)));
    let far = vec![mk("k", "Kandy", None, Some((7.2906, 80.6337)))];
    let hit0 = eval(far.clone(), |q| {
        (q.lat, q.lng) = (Some(6.9271), Some(79.8612));
    });
    assert_eq!(hit0.ok().map(|v| v.0), Some(0));
    let hit1 = eval(far, |q| {
        (q.lat, q.lng, q.radius_km) = (Some(6.9271), Some(79.8612), Some(9999.0));
    });
    assert_eq!(hit1.ok().map(|v| v.0), Some(1));
}

/// Verifies `publicEnabled: false` exclusion and strict non-PHI sanitization.
#[test]
fn opt_out_and_non_phi_sanitization() {
    let off = json!({"clinic": {"name": "Priv", "code": "p", "publicEnabled": false}});
    assert!(sanitize(&off, "p", "Priv", None).is_none());
    let raw = json!({
        "patients": [{"name": "Jane Doe"}], "apiSecret": "sk-secret",
        "clinic": {"name": "Ward", "regNumber": "SLMC-44", "languages": "English, Sinhala",
            "consultFee": 3000, "opdMorning": "08:00-12:00", "lat": 6.91, "lng": 79.86,
            "publicEnabled": true, "featured": true, "paidRank": 1}
    });
    let prof = sanitize(&raw, "wc", "Fallback", Some("Colombo"));
    let out = serde_json::to_string(&prof).unwrap_or_default();
    for bad in ["Jane Doe", "sk-secret", "paidRank", "featured"] {
        assert!(!out.contains(bad), "leaked {bad}");
    }
    if let Some(p) = prof {
        assert_eq!(p.code, "wc");
        assert_eq!(p.city.as_deref(), Some("Colombo"));
        assert_eq!(p.reg_number.as_deref(), Some("SLMC-44"));
        assert_eq!(p.consult_fee.as_deref(), Some("3000"));
        assert_eq!(p.languages, vec!["English", "Sinhala"]);
    }
}

/// Verifies geo/text filtering, NMC distance/reg/name sort, SEO threshold `>= 3`, and validation.
#[test]
fn filtering_nmc_sorting_seo_and_validation() {
    let mut d = mk("c4", "Dental", Some("R4"), Some((6.894, 79.855)));
    (d.locality, d.specialty) = (Some("Bambalapitiya".into()), Some("Dental".into()));
    let list = vec![
        mk("far", "Alpha", Some("R1"), Some((6.960, 79.861))),
        mk("near", "Zeta", None, Some((6.928, 79.861))),
        mk("tb", "Beta", Some("R2"), Some((6.940, 79.861))),
        mk("ta", "Acme", Some("R3"), Some((6.940, 79.861))),
        mk("tu", "Aardvark", None, Some((6.940, 79.861))),
        mk("noc", "NoCoords", Some("R5"), None),
        d,
    ];
    let want: Vec<String> = ["near", "ta", "tb", "tu", "far"].map(Into::into).into();
    let geo_out = eval(list.clone(), |q| {
        (q.lat, q.lng, q.radius_km) = (Some(6.9271), Some(79.8612), Some(10.0));
        q.specialty = Some("cardio".into());
    });
    assert_eq!(geo_out.ok(), Some((5, true, want)));
    let txt_out = eval(list, |q| {
        (q.city, q.locality) = (Some("colombo".into()), Some("bambalapitiya".into()));
        q.q = Some("dental".into());
    });
    assert_eq!(txt_out.ok(), Some((1, false, vec!["c4".into()])));
    let mut sm = vec![mk("1", "A", Some("R1"), None)];
    sm.push(mk("2", "B", Some("R2"), None));
    assert_eq!(eval(sm.clone(), |_| {}).ok().map(|v| v.1), Some(false));
    sm.push(mk("3", "C", Some("R3"), None));
    assert_eq!(
        eval(sm, |q| q.limit = Some(2)).ok(),
        Some((3, true, vec!["1".into(), "2".into()]))
    );
    let bad = eval(Vec::new(), |q| (q.lat, q.lng) = (Some(91.0), Some(79.8)));
    assert!(matches!(bad, Err(AppError::BadRequest(_))));
}
