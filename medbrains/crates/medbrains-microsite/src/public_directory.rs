//! Public, read-only, NMC-compliant geo-location doctor directory (`GET /api/public/doctors`).

#[cfg(test)]
#[path = "public_directory_tests.rs"]
mod tests;

use axum::extract::{Query, State};
use axum::{Json, Router, routing::get};
use medbrains_kernel::config::list_active_tenant_settings;
use medbrains_server_core::{error::AppError, state::AppState};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// Query parameters for `GET /api/public/doctors`.
#[derive(Debug, Default, Deserialize)]
pub struct PublicDoctorsQuery {
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub radius_km: Option<f64>,
    pub city: Option<String>,
    pub locality: Option<String>,
    pub specialty: Option<String>,
    pub q: Option<String>,
    pub limit: Option<usize>,
}

/// Sanitized, non-PHI public clinic profile returned by `GET /api/public/doctors`.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct PublicDoctorProfile {
    pub name: String,
    pub code: String,
    pub doctor: Option<String>,
    pub qualification: Option<String>,
    pub reg_number: Option<String>,
    pub specialty: Option<String>,
    pub country: Option<String>,
    pub city: Option<String>,
    pub locality: Option<String>,
    pub postal_code: Option<String>,
    pub address: Option<String>,
    pub phone: Option<String>,
    pub languages: Vec<String>,
    pub consult_fee: Option<String>,
    pub opd_morning: Option<String>,
    pub opd_evening: Option<String>,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub distance_km: Option<f64>,
}

/// Response envelope for `GET /api/public/doctors`.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct PublicDoctorsResponse {
    pub total: usize,
    pub locality_seo_indexable: bool,
    pub doctors: Vec<PublicDoctorProfile>,
}

/// Public unauthenticated router exposing `GET /api/public/doctors`.
pub fn public_router() -> Router<AppState> {
    Router::new().route("/api/public/doctors", get(list_public_doctors))
}

/// `GET /api/public/doctors` — public NMC-compliant clinic directory sorted strictly by distance.
pub async fn list_public_doctors(
    State(state): State<AppState>,
    Query(query): Query<PublicDoctorsQuery>,
) -> Result<Json<PublicDoctorsResponse>, AppError> {
    let _ = parse_origin(query.lat, query.lng)?;
    let rows = list_active_tenant_settings(&state.db, "doctalk", "workspace", 200).await?;
    let list = rows
        .iter()
        .filter_map(|(c, n, ct, v)| sanitize_clinic_profile(v, c, n, ct.as_deref()))
        .collect();
    Ok(Json(build_directory_response(list, &query)?))
}

/// Computes the great-circle Haversine distance in kilometers between two WGS-84 coordinates.
#[must_use]
pub fn haversine_km(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    let s_lat = ((lat2 - lat1).to_radians() * 0.5).sin();
    let s_lng = ((lng2 - lng1).to_radians() * 0.5).sin();
    let a =
        (lat1.to_radians().cos() * lat2.to_radians().cos() * s_lng).mul_add(s_lng, s_lat * s_lat);
    6_371.008_8 * 2.0 * a.clamp(0.0, 1.0).sqrt().asin()
}

/// Extracts only whitelisted non-PHI fields from `value->'clinic'`; returns `None` when opted out.
#[must_use]
pub fn sanitize_clinic_profile(
    value: &Value,
    tenant_code: &str,
    tenant_name: &str,
    tenant_city: Option<&str>,
) -> Option<PublicDoctorProfile> {
    let c = value.get("clinic")?.as_object()?;
    if c.get("publicEnabled")
        .or_else(|| c.get("public_enabled"))
        .and_then(Value::as_bool)
        == Some(false)
    {
        return None;
    }
    let s = |a, b| {
        c.get(a)
            .or_else(|| c.get(b))
            .and_then(Value::as_str)
            .and_then(trim)
    };
    let (name, code) = (
        s("name", "name").or_else(|| trim(tenant_name))?,
        s("code", "code").or_else(|| trim(tenant_code))?,
    );
    let (xy, consult_fee, languages) = parse_clinic_extras(c);
    Some(PublicDoctorProfile {
        name,
        code,
        doctor: s("doctor", "doctor"),
        qualification: s("qualification", "qualification"),
        reg_number: s("regNumber", "reg_number"),
        specialty: s("specialty", "specialty"),
        country: s("country", "country"),
        city: s("city", "city").or_else(|| tenant_city.and_then(trim)),
        locality: s("locality", "locality"),
        postal_code: s("postalCode", "postal_code"),
        address: s("address", "address"),
        phone: s("phone", "phone"),
        languages,
        consult_fee,
        opd_morning: s("opdMorning", "opd_morning"),
        opd_evening: s("opdEvening", "opd_evening"),
        lat: xy.map(|p| p.0),
        lng: xy.map(|p| p.1),
        distance_km: None,
    })
}

/// Filters, scores by distance, ranks strictly without paid boosts, and bounds the directory page.
pub fn build_directory_response(
    candidates: Vec<PublicDoctorProfile>,
    query: &PublicDoctorsQuery,
) -> Result<PublicDoctorsResponse, AppError> {
    let origin = parse_origin(query.lat, query.lng)?;
    let r = query
        .radius_km
        .filter(|k| k.is_finite())
        .map_or(50.0, |k| k.clamp(1.0, 500.0));
    let limit = query.limit.unwrap_or(30).clamp(1, 100);
    let mut matched: Vec<(Option<f64>, PublicDoctorProfile)> = candidates
        .into_iter()
        .filter(|p| matches_filters(p, query))
        .filter_map(|mut p| match (origin, p.lat, p.lng) {
            (Some((ql, qg)), Some(cl), Some(cg)) => {
                let km = haversine_km(ql, qg, cl, cg);
                (km <= r).then(|| {
                    p.distance_km = Some((km * 100.0).round() / 100.0);
                    (Some(km), p)
                })
            }
            (Some(_), _, _) => None,
            (None, _, _) => Some((None, p)),
        })
        .collect();
    let ver = |p: &PublicDoctorProfile| p.reg_number.as_deref().is_some_and(|v| !v.is_empty());
    matched.sort_by(|(da, a), (db, b)| {
        let (na, nb) = (a.name.to_ascii_lowercase(), b.name.to_ascii_lowercase());
        da.unwrap_or(f64::INFINITY)
            .total_cmp(&db.unwrap_or(f64::INFINITY))
            .then_with(|| ver(b).cmp(&ver(a)))
            .then_with(|| na.cmp(&nb))
            .then_with(|| a.code.cmp(&b.code))
    });
    let total = matched.len();
    let doctors = matched.into_iter().take(limit).map(|(_, p)| p).collect();
    Ok(PublicDoctorsResponse {
        total,
        locality_seo_indexable: total >= 3,
        doctors,
    })
}

/// Validates optional query coordinates and returns an origin pair when both are supplied.
fn parse_origin(lat: Option<f64>, lng: Option<f64>) -> Result<Option<(f64, f64)>, AppError> {
    if lat.is_some_and(|la| !la.is_finite() || !(-90.0..=90.0).contains(&la))
        || lng.is_some_and(|ln| !ln.is_finite() || !(-180.0..=180.0).contains(&ln))
    {
        return Err(AppError::BadRequest("Invalid coordinates".into()));
    }
    Ok(lat.zip(lng))
}

/// Parses optional clinic coordinates, consultation fee, and spoken languages from JSON.
fn parse_clinic_extras(
    c: &Map<String, Value>,
) -> (Option<(f64, f64)>, Option<String>, Vec<String>) {
    let f = |k| match c.get(k)? {
        Value::Number(n) => n.as_f64().filter(|v| v.is_finite()),
        Value::String(s) => s.trim().parse::<f64>().ok().filter(|v| v.is_finite()),
        _ => None,
    };
    let in_b = |(a, b): &(f64, f64)| (-90.0..=90.0).contains(a) && (-180.0..=180.0).contains(b);
    let xy = f("lat").zip(f("lng")).filter(in_b);
    let fee = match c.get("consultFee").or_else(|| c.get("consult_fee")) {
        Some(Value::String(s)) => trim(s),
        Some(Value::Number(n)) => Some(n.to_string()),
        _ => None,
    };
    let langs = match c.get("languages") {
        Some(Value::Array(a)) => a.iter().filter_map(|v| trim(v.as_str()?)).collect(),
        Some(Value::String(csv)) => csv.split(',').filter_map(trim).collect(),
        _ => Vec::new(),
    };
    (xy, fee, langs)
}

/// Returns a trimmed owned string when non-empty.
fn trim(s: &str) -> Option<String> {
    (!s.trim().is_empty()).then(|| s.trim().to_owned())
}

/// Applies optional `city`, `locality`, `specialty`, and `q` case-insensitive substring filters.
fn matches_filters(p: &PublicDoctorProfile, query: &PublicDoctorsQuery) -> bool {
    let norm = |o: &Option<String>| trim(o.as_deref()?).map(|s| s.to_ascii_lowercase());
    let ci = |h: Option<&str>, n: &str| h.is_some_and(|t| t.to_ascii_lowercase().contains(n));
    let ok = norm(&query.city).is_none_or(|c| ci(p.city.as_deref(), &c))
        && norm(&query.locality)
            .is_none_or(|l| ci(p.locality.as_deref(), &l) || ci(p.address.as_deref(), &l))
        && norm(&query.specialty).is_none_or(|s| ci(p.specialty.as_deref(), &s));
    ok && norm(&query.q).is_none_or(|n| {
        [
            Some(p.name.as_str()),
            p.doctor.as_deref(),
            p.qualification.as_deref(),
            p.specialty.as_deref(),
            p.city.as_deref(),
            p.locality.as_deref(),
            p.address.as_deref(),
            p.postal_code.as_deref(),
        ]
        .into_iter()
        .any(|h| ci(h, &n))
            || p.languages.iter().any(|l| ci(Some(l), &n))
    })
}
