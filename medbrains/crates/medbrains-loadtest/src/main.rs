// MedBrains — Goose Load Testing
//
// Usage:
//   cargo run --release -p medbrains-loadtest -- \
//     --host http://localhost:3000 --users 10 --hatch-rate 2 --run-time 30s
//
// Reports:
//   --report-file target/loadtest-report.html

use goose::prelude::*;
use serde_json::json;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;

mod generated;

// ── Session State ──────────────────────────────────────────────

/// Per-user session holding the CSRF token + cached seed IDs.
///
/// Master IDs (drug, lab test, OPD/IPD departments) are resolved once
/// per virtual user via `seed_cache` and reused across iterations.
#[derive(Debug, Default)]
pub(crate) struct Session {
    pub csrf_token: Option<String>,
    // Master / catalog IDs (read from list endpoints).
    pub drug_id: Option<String>,
    pub drug_name: Option<String>,
    pub lab_test_id: Option<String>,
    pub opd_dept_id: Option<String>,
    pub ipd_dept_id: Option<String>,
    // Per-user resources created at start so generated transactions
    // hit a real {id} instead of a placeholder UUID.
    pub patient_id: Option<String>,
    pub encounter_id: Option<String>,
    pub prescription_id: Option<String>,
    pub lab_order_id: Option<String>,
    pub pharmacy_order_id: Option<String>,
    pub invoice_id: Option<String>,
    pub admission_id: Option<String>,
    pub bed_id: Option<String>,
    pub ward_id: Option<String>,
    pub user_id: Option<String>,
    pub role_id: Option<String>,
    pub tenant_id: Option<String>,
    // Universal cache: parent collection URL → first row's id discovered
    // by `lookup_first_id`. Populated lazily so the AllEndpoints
    // resolver can substitute `{id}` for paths whose parent has at
    // least one seeded row.
    pub discovered: HashMap<String, Option<String>>,
}

// ── Helpers ────────────────────────────────────────────────────

/// POST with JSON body + CSRF header.
pub(crate) async fn json_post(
    user: &mut GooseUser,
    path: &str,
    body: &serde_json::Value,
) -> TransactionResult {
    let _ = json_request(user, GooseMethod::Post, path, Some(body)).await?;
    Ok(())
}

/// PUT with JSON body + CSRF header.
pub(crate) async fn json_put(
    user: &mut GooseUser,
    path: &str,
    body: &serde_json::Value,
) -> TransactionResult {
    let _ = json_request(user, GooseMethod::Put, path, Some(body)).await?;
    Ok(())
}

/// POST/PUT/PATCH with JSON body that returns the response JSON value.
/// Used by chained transactions that need the new resource's `id`.
pub(crate) async fn json_request(
    user: &mut GooseUser,
    method: GooseMethod,
    path: &str,
    body: Option<&serde_json::Value>,
) -> Result<Option<serde_json::Value>, Box<TransactionError>> {
    let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
    let csrf = session.lock().await.csrf_token.clone();

    let mut reqwest_builder = user.get_request_builder(&method, path)?;
    if let Some(b) = body {
        reqwest_builder = reqwest_builder.json(b);
    }
    if let Some(token) = &csrf {
        reqwest_builder = reqwest_builder.header("X-CSRF-Token", token.as_str());
    }

    let method_label = format!("{method:?}");
    let request = GooseRequest::builder()
        .path(path)
        .method(method)
        .set_request_builder(reqwest_builder)
        .build();

    let goose = user.request(request).await?;
    if let Ok(resp) = goose.response {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() && std::env::var("LOADTEST_DEBUG").is_ok() {
            eprintln!("[loadtest] {method_label} {path} -> {status}: {text}");
        }
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
            return Ok(Some(value));
        }
    }
    Ok(None)
}

/// Authenticated GET that parses the response JSON.
pub(crate) async fn json_get(
    user: &mut GooseUser,
    path: &str,
) -> Result<Option<serde_json::Value>, Box<TransactionError>> {
    let goose = user.get(path).await?;
    if let Ok(resp) = goose.response
        && let Ok(value) = resp.json::<serde_json::Value>().await
    {
        return Ok(Some(value));
    }
    Ok(None)
}

/// Generate a unique-ish suffix from the system clock — used to build
/// patient names, phone numbers, etc. across virtual users.
fn unique_suffix() -> u32 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos()
}

// ── Entry Point ────────────────────────────────────────────────

#[tokio::main]
async fn main() -> Result<(), GooseError> {
    GooseAttack::initialize()?
        // ── Scenario 1: Health Check (no auth, lightweight) ──
        .register_scenario(
            scenario!("HealthCheck")
                .set_weight(2)?
                .set_wait_time(Duration::from_secs(1), Duration::from_secs(3))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(health_check)),
        )
        // ── Scenario 2: Auth Flow (login → me → logout) ──
        .register_scenario(
            scenario!("AuthFlow")
                .set_weight(3)?
                .set_wait_time(Duration::from_secs(1), Duration::from_secs(3))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(get_me))

        )
        // ── Scenario 3: Patient Browse (list + search) ──
        .register_scenario(
            scenario!("PatientBrowse")
                .set_weight(5)?
                .set_wait_time(Duration::from_secs(2), Duration::from_secs(5))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(list_patients))
                .register_transaction(transaction!(search_patients))
                .register_transaction(transaction!(list_patients_page2))

        )
        // ── Scenario 4: Patient Registration ──
        .register_scenario(
            scenario!("PatientRegistration")
                .set_weight(2)?
                .set_wait_time(Duration::from_secs(3), Duration::from_secs(8))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(create_patient))

        )
        // ── Scenario 5: Dashboard Overview ──
        .register_scenario(
            scenario!("DashboardOverview")
                .set_weight(3)?
                .set_wait_time(Duration::from_secs(5), Duration::from_secs(10))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(dashboard_load))

        )
        // ── Scenario 6: Master Data Reads ──
        .register_scenario(
            scenario!("MasterDataReads")
                .set_weight(1)?
                .set_wait_time(Duration::from_secs(2), Duration::from_secs(6))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(read_religions))
                .register_transaction(transaction!(read_occupations))
                .register_transaction(transaction!(read_relations))

        )
        // ── Scenario 7: Lab Order Flow (multi-step) ──
        // patient → encounter → lab order → fetch → cancel
        .register_scenario(
            scenario!("LabOrderFlow")
                .set_weight(3)?
                .set_wait_time(Duration::from_secs(2), Duration::from_secs(5))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(seed_cache).set_on_start())
                .register_transaction(transaction!(lab_order_flow))

        )
        // ── Scenario 8: Pharmacy Dispense Flow (multi-step) ──
        // patient → encounter → prescription → pharmacy order → dispense
        .register_scenario(
            scenario!("PharmacyDispenseFlow")
                .set_weight(3)?
                .set_wait_time(Duration::from_secs(3), Duration::from_secs(7))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(seed_cache).set_on_start())
                .register_transaction(transaction!(pharmacy_dispense_flow))

        )
        // ── Scenario 9: Billing Invoice Flow (multi-step) ──
        // patient → encounter → invoice → fetch detail
        .register_scenario(
            scenario!("BillingInvoiceFlow")
                .set_weight(2)?
                .set_wait_time(Duration::from_secs(3), Duration::from_secs(7))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(seed_cache).set_on_start())
                .register_transaction(transaction!(billing_invoice_flow))

        )
        // ── Scenario 10: IPD Admission Flow (multi-step) ──
        // patient → admission → fetch detail
        .register_scenario(
            scenario!("IpdAdmissionFlow")
                .set_weight(2)?
                .set_wait_time(Duration::from_secs(4), Duration::from_secs(10))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(seed_cache).set_on_start())
                .register_transaction(transaction!(ipd_admission_flow))

        )
        .register_scenario(
            scenario!("ClinicalShift")
                .set_weight(4)?
                .set_wait_time(Duration::from_secs(3), Duration::from_secs(8))?
                .register_transaction(transaction!(init_session).set_on_start())
                .register_transaction(transaction!(login).set_on_start())
                .register_transaction(transaction!(seed_cache).set_on_start())
                .register_transaction(transaction!(shift_start).set_on_start())
                .register_transaction(transaction!(clinical_shift))
        )
        // ── Scenario 11: AllEndpoints (auto-generated breadth coverage) ──
        // One transaction per (method, path) parsed from routes/mod.rs.
        // Hits 939+ endpoints with placeholder UUIDs / empty bodies. 4xx/5xx
        // responses are expected for endpoints that need real resource state;
        // we still record latency + status histograms to spot regressions.
        .register_scenario(generated::build_all_endpoints_scenario()?.set_weight(1)?)
        .execute()
        .await?;

    Ok(())
}

// ── Session Init ───────────────────────────────────────────────

pub(crate) async fn init_session(user: &mut GooseUser) -> TransactionResult {
    user.set_session_data(Arc::new(Mutex::new(Session::default())));
    Ok(())
}

// ── Health ─────────────────────────────────────────────────────

async fn health_check(user: &mut GooseUser) -> TransactionResult {
    let _goose = user.get("/api/health").await?;
    Ok(())
}

// ── Auth ───────────────────────────────────────────────────────

/// One sign-in for the whole run, shared by every virtual user: the box limits sign-ins to 5 a
/// minute per address on purpose, so sign-in is not what this tool measures.
static SHARED_SESSION: tokio::sync::OnceCell<(String, String)> = tokio::sync::OnceCell::const_new();

/// Skips TLS certificate checks only under `LOADTEST_INSECURE_TLS=1` (a self-signed test box).
static INSECURE_TLS: std::sync::LazyLock<bool> =
    std::sync::LazyLock::new(|| std::env::var("LOADTEST_INSECURE_TLS").is_ok_and(|v| v == "1"));

/// Signs in once (outside goose's metrics) and returns the session's cookie header and CSRF token.
async fn shared_session(base: &str) -> Result<(String, String), String> {
    let username = std::env::var("LOADTEST_USERNAME").unwrap_or_else(|_| "admin".to_owned());
    let password = std::env::var("LOADTEST_PASSWORD").unwrap_or_else(|_| "admin123".to_owned());
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(*INSECURE_TLS)
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .post(format!("{base}/api/auth/login"))
        .header("Content-Type", "application/json")
        .body(json!({ "username": username, "password": password }).to_string())
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let cookies: Vec<String> = resp
        .headers()
        .get_all("set-cookie")
        .iter()
        .filter_map(|v| v.to_str().ok())
        .filter_map(|v| v.split(';').next().map(str::to_owned))
        .collect();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    let csrf = serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| {
            v.get("csrf_token")
                .and_then(|t| t.as_str())
                .map(str::to_owned)
        })
        .ok_or_else(|| {
            format!(
                "sign-in {status}: {}",
                text.chars().take(200).collect::<String>()
            )
        })?;
    Ok((cookies.join("; "), csrf))
}

/// Gives this virtual user a client carrying the shared session. With `LOADTEST_FORWARDED=1`
/// each user also sends its own `X-Forwarded-For`, so a box told to trust this computer as a
/// proxy sees many staff terminals instead of one address.
pub(crate) async fn login(user: &mut GooseUser) -> TransactionResult {
    let base = user.base_url.as_str().trim_end_matches('/').to_owned();
    let (cookie, csrf) = match SHARED_SESSION
        .get_or_try_init(|| shared_session(&base))
        .await
    {
        Ok(found) => found.clone(),
        Err(e) => {
            eprintln!("[loadtest] {e}");
            std::process::exit(2);
        }
    };
    let mut headers = reqwest::header::HeaderMap::new();
    let mut put = |name: &'static str, value: &str| {
        if let Ok(v) = reqwest::header::HeaderValue::from_str(value) {
            headers.insert(name, v);
        }
    };
    put("cookie", &cookie);
    put("x-csrf-token", &csrf);
    if std::env::var("LOADTEST_FORWARDED").is_ok() {
        let i = user.weighted_users_index;
        put(
            "x-forwarded-for",
            &format!("10.77.{}.{}", i / 250, i % 250 + 1),
        );
    }
    let builder = reqwest::Client::builder()
        .default_headers(headers)
        .danger_accept_invalid_certs(*INSECURE_TLS)
        .timeout(Duration::from_secs(60));
    user.set_client_builder(builder).await?;
    let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
    session.lock().await.csrf_token = Some(csrf);
    Ok(())
}

// ── Clinical shift: OPD queue, case sheet, bed board, wards, dashboard tiles ──

/// Makes this user's own patient and OPD encounter, so the case-sheet calls hit a real record.
async fn shift_start(user: &mut GooseUser) -> TransactionResult {
    if let Some(pid) = create_patient_inline(user).await? {
        let enc = create_encounter_inline(user, &pid).await?;
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        let mut s = session.lock().await;
        s.patient_id = Some(pid);
        s.encounter_id = enc;
    }
    Ok(())
}

/// What a doctor's or nurse's screen asks for over one patient: the queue, the case sheet
/// (consultation and vitals, read and write), the bed board, the wards and the dashboard tiles.
async fn clinical_shift(user: &mut GooseUser) -> TransactionResult {
    let _ = user.get("/api/opd/queue").await?;
    let _ = user.get("/api/opd/encounters?page=1&per_page=20").await?;
    let enc = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.encounter_id.clone()
    };
    if let Some(e) = enc {
        let _ = json_get(user, &format!("/api/opd/encounters/{e}/consultation")).await?;
        let _ = json_get(user, &format!("/api/opd/encounters/{e}/vitals")).await?;
        let vitals = json!({ "temperature": 37.1, "pulse": 82, "systolic_bp": 124,
            "diastolic_bp": 80, "respiratory_rate": 16, "spo2": 98 });
        json_post(user, &format!("/api/opd/encounters/{e}/vitals"), &vitals).await?;
    }
    let _ = user.get("/api/ipd/bed-dashboard").await?;
    let _ = user.get("/api/ipd/wards").await?;
    let _ = user.get("/api/dashboard/summary").await?;
    Ok(())
}

async fn get_me(user: &mut GooseUser) -> TransactionResult {
    let _goose = user.get("/api/auth/me").await?;
    Ok(())
}

/// Kept for ad-hoc smoke runs that want to drive the full auth lifecycle.
/// Not registered on any scenario by default — logout bumps `perm_version`
/// which invalidates the access token shared by every virtual user (they
/// all impersonate `admin`), so concurrent logout produces 401s that
/// pollute the loadtest signal.
#[allow(dead_code)]
async fn logout(user: &mut GooseUser) -> TransactionResult {
    json_post(user, "/api/auth/logout", &json!({})).await
}

// ── Patients ───────────────────────────────────────────────────

async fn list_patients(user: &mut GooseUser) -> TransactionResult {
    let _goose = user.get("/api/patients?page=1&per_page=20").await?;
    Ok(())
}

async fn list_patients_page2(user: &mut GooseUser) -> TransactionResult {
    let _goose = user.get("/api/patients?page=2&per_page=20").await?;
    Ok(())
}

async fn search_patients(user: &mut GooseUser) -> TransactionResult {
    let names = [
        "john", "jane", "raj", "priya", "kumar", "singh", "patel", "sharma",
    ];
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos() as usize;
    let idx = nanos % names.len();
    let path = format!("/api/patients?search={}&per_page=10", names[idx]);
    let _goose = user.get(&path).await?;
    Ok(())
}

async fn create_patient(user: &mut GooseUser) -> TransactionResult {
    let id = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos();
    let body = json!({
        "first_name": format!("Load{}", id % 100_000),
        "last_name": format!("Test{}", id % 100_000),
        "gender": "male",
        "date_of_birth": "1985-06-15",
        "phone": format!("90{:08}", id % 100_000_000),
    });
    json_post(user, "/api/patients", &body).await
}

// ── Dashboard ──────────────────────────────────────────────────

async fn dashboard_load(user: &mut GooseUser) -> TransactionResult {
    let _health = user.get("/api/health").await?;
    let _patients = user.get("/api/patients?page=1&per_page=5").await?;
    Ok(())
}

// ── Master Data ────────────────────────────────────────────────

async fn read_religions(user: &mut GooseUser) -> TransactionResult {
    let _goose = user.get("/api/masters/religions").await?;
    Ok(())
}

async fn read_occupations(user: &mut GooseUser) -> TransactionResult {
    let _goose = user.get("/api/masters/occupations").await?;
    Ok(())
}

async fn read_relations(user: &mut GooseUser) -> TransactionResult {
    let _goose = user.get("/api/masters/relations").await?;
    Ok(())
}

// ── Seed Cache ─────────────────────────────────────────────────
//
// Resolve master IDs once per virtual user (drugs, lab tests, OPD/IPD
// departments). Subsequent flow transactions reuse them so each iteration
// only stresses the operational endpoints, not the lookup ones.

pub(crate) async fn seed_cache(user: &mut GooseUser) -> TransactionResult {
    // ── 1. Cache master IDs from list endpoints ─────────────
    let depts = json_get(user, "/api/setup/departments").await?;
    let drugs = json_get(user, "/api/pharmacy/catalog").await?;
    let tests = json_get(user, "/api/lab/catalog").await?;
    let beds = json_get(user, "/api/ipd/beds/available").await?;
    let users_list = json_get(user, "/api/setup/users").await?;
    let roles_list = json_get(user, "/api/setup/roles").await?;
    let me = json_get(user, "/api/auth/me").await?;

    {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        let mut s = session.lock().await;

        if let Some(arr) = depts.as_ref().and_then(|v| v.as_array()) {
            s.opd_dept_id = first_id_matching(arr, &["opd", "general", "consultation"]);
            s.ipd_dept_id = first_id_matching(arr, &["ipd", "medicine", "ward", "inpatient"])
                .or_else(|| s.opd_dept_id.clone());
        }
        if let Some(first) = drugs
            .as_ref()
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
        {
            s.drug_id = first.get("id").and_then(|v| v.as_str()).map(str::to_owned);
            s.drug_name = first
                .get("name")
                .and_then(|v| v.as_str())
                .map(str::to_owned);
        }
        if let Some(first) = tests
            .as_ref()
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
        {
            s.lab_test_id = first.get("id").and_then(|v| v.as_str()).map(str::to_owned);
        }
        if let Some(first) = beds
            .as_ref()
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
        {
            s.bed_id = first
                .get("location_id")
                .or_else(|| first.get("id"))
                .and_then(|v| v.as_str())
                .map(str::to_owned);
            s.ward_id = first
                .get("ward_id")
                .and_then(|v| v.as_str())
                .map(str::to_owned);
        }
        if let Some(first) = users_list
            .as_ref()
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
        {
            s.user_id = first.get("id").and_then(|v| v.as_str()).map(str::to_owned);
        }
        if let Some(first) = roles_list
            .as_ref()
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
        {
            s.role_id = first.get("id").and_then(|v| v.as_str()).map(str::to_owned);
        }
        if let Some(obj) = me.as_ref() {
            if s.user_id.is_none() {
                s.user_id = obj.get("id").and_then(|v| v.as_str()).map(str::to_owned);
            }
            s.tenant_id = obj
                .get("tenant_id")
                .and_then(|v| v.as_str())
                .map(str::to_owned);
        }
    }

    // ── 2. Bootstrap a real patient + downstream resources ──
    // Each is wrapped so a failure on one (e.g. missing dept seed)
    // doesn't kill the whole on_start; the placeholder UUID falls
    // back to 404 just like before for that sub-tree only.
    bootstrap_patient(user).await;
    bootstrap_encounter(user).await;
    bootstrap_invoice(user).await;
    bootstrap_lab_order(user).await;
    bootstrap_pharmacy_order(user).await;
    bootstrap_admission(user).await;
    Ok(())
}

async fn bootstrap_patient(user: &mut GooseUser) {
    if let Ok(Some(id)) = create_patient_inline(user).await {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.patient_id = Some(id);
    }
}

async fn bootstrap_encounter(user: &mut GooseUser) {
    let patient_id = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.patient_id.clone()
    };
    let Some(pid) = patient_id else { return };
    if let Ok(Some(eid)) = create_encounter_inline(user, &pid).await {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.encounter_id = Some(eid);
    }
}

async fn bootstrap_invoice(user: &mut GooseUser) {
    let (patient_id, encounter_id) = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        let s = session.lock().await;
        (s.patient_id.clone(), s.encounter_id.clone())
    };
    let (Some(pid), Some(eid)) = (patient_id, encounter_id) else {
        return;
    };
    let resp = json_request(
        user,
        GooseMethod::Post,
        "/api/billing/invoices",
        Some(&json!({ "patient_id": pid, "encounter_id": eid })),
    )
    .await;
    if let Ok(Some(v)) = resp
        && let Some(id) = v.get("id").and_then(|v| v.as_str())
    {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.invoice_id = Some(id.to_owned());
    }
}

async fn bootstrap_lab_order(user: &mut GooseUser) {
    let (patient_id, encounter_id, test_id) = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        let s = session.lock().await;
        (
            s.patient_id.clone(),
            s.encounter_id.clone(),
            s.lab_test_id.clone(),
        )
    };
    let (Some(pid), Some(eid), Some(tid)) = (patient_id, encounter_id, test_id) else {
        return;
    };
    let resp = json_request(
        user,
        GooseMethod::Post,
        "/api/lab/orders",
        Some(&json!({
            "patient_id": pid,
            "encounter_id": eid,
            "test_id": tid,
            "priority": "routine",
        })),
    )
    .await;
    if let Ok(Some(v)) = resp
        && let Some(id) = v.get("id").and_then(|v| v.as_str())
    {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.lab_order_id = Some(id.to_owned());
    }
}

async fn bootstrap_pharmacy_order(user: &mut GooseUser) {
    let (patient_id, encounter_id, drug_id, drug_name) = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        let s = session.lock().await;
        (
            s.patient_id.clone(),
            s.encounter_id.clone(),
            s.drug_id.clone(),
            s.drug_name.clone(),
        )
    };
    let (Some(pid), Some(eid), Some(did), Some(dname)) =
        (patient_id, encounter_id, drug_id, drug_name)
    else {
        return;
    };
    let resp = json_request(
        user,
        GooseMethod::Post,
        "/api/pharmacy/orders",
        Some(&json!({
            "patient_id": pid,
            "encounter_id": eid,
            "dispensing_type": "prescription",
            "items": [{
                "catalog_item_id": did,
                "drug_name": dname,
                "quantity": 5,
                "unit_price": 1,
            }],
        })),
    )
    .await;
    if let Ok(Some(v)) = resp
        && let Some(id) = v
            .get("order")
            .and_then(|o| o.get("id"))
            .and_then(|v| v.as_str())
    {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.pharmacy_order_id = Some(id.to_owned());
    }
}

async fn bootstrap_admission(user: &mut GooseUser) {
    let (patient_id, ipd_dept_id, bed_id) = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        let s = session.lock().await;
        (
            s.patient_id.clone(),
            s.ipd_dept_id.clone(),
            s.bed_id.clone(),
        )
    };
    let Some(pid) = patient_id else { return };
    let Some(did) = ipd_dept_id else { return };
    let body = if let Some(bed) = bed_id {
        json!({
            "patient_id": pid,
            "department_id": did,
            "bed_id": bed,
            "admission_source": "opd",
            "doctor_id": std::env::var("LOADTEST_DOCTOR_ID").ok(),
        })
    } else {
        json!({
            "patient_id": pid,
            "department_id": did,
            "admission_source": "opd",
            "doctor_id": std::env::var("LOADTEST_DOCTOR_ID").ok(),
        })
    };
    let resp = json_request(user, GooseMethod::Post, "/api/ipd/admissions", Some(&body)).await;
    if let Ok(Some(v)) = resp
        && let Some(id) = v
            .get("admission")
            .and_then(|a| a.get("id"))
            .and_then(|v| v.as_str())
    {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.admission_id = Some(id.to_owned());
    }
}

/// Substitute `{name}` placeholders in a path template with real IDs.
///
/// Resolution order per `{name}` segment:
///   1. Static cache: if the name maps to a bootstrapped resource
///      (`patient_id`, `encounter_id`, etc.), use that.
///   2. Generic `{id}` / `{_}`: derive the parent collection URL by
///      stripping everything from `/{id}` onward, GET that URL, take
///      `.id` of the first row, cache under `Session.discovered`.
///   3. Date / period defaults for query path params.
///   4. Placeholder UUID fallback (preserves the old smoke-test
///      behavior — endpoint 404s but goose still records latency).
pub(crate) async fn resolve_path(user: &mut GooseUser, template: &str) -> String {
    let placeholder_uuid = "00000000-0000-0000-0000-000000000000";

    // Walk the template, collecting ordered (literal | placeholder) segments.
    let segments = parse_segments(template);

    let mut resolved_values: Vec<String> = Vec::new();
    for seg in &segments {
        if let Segment::Placeholder(name) = seg {
            // 1. Static cache (short-lived lock).
            let cached = {
                let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
                let s = session.lock().await;
                lookup_static(&s, name, template)
            };
            if let Some(v) = cached {
                resolved_values.push(v);
                continue;
            }

            // 2. Generic {id}/{_}: discover via parent collection.
            if matches!(name.as_str(), "id" | "_")
                && let Some(parent) = parent_url_for_id(template)
            {
                let already = {
                    let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
                    let s = session.lock().await;
                    s.discovered.get(&parent).cloned()
                };
                let discovered = if let Some(prior) = already {
                    prior
                } else {
                    let result = lookup_first_id(user, &parent).await;
                    let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
                    let mut s = session.lock().await;
                    s.discovered.insert(parent, result.clone());
                    result
                };
                if let Some(id) = discovered {
                    resolved_values.push(id);
                    continue;
                }
            }

            // 3. Date / period defaults.
            if let Some(default) = static_default(name) {
                resolved_values.push(default);
                continue;
            }

            // 4. Placeholder fallback.
            resolved_values.push(placeholder_uuid.to_owned());
        }
    }

    // Stitch literals + resolved placeholders back together.
    let mut out = String::with_capacity(template.len() + 32);
    let mut idx = 0;
    for seg in &segments {
        match seg {
            Segment::Literal(s) => out.push_str(s),
            Segment::Placeholder(_) => {
                out.push_str(&resolved_values[idx]);
                idx += 1;
            }
        }
    }
    out
}

#[derive(Debug)]
enum Segment {
    Literal(String),
    Placeholder(String),
}

fn parse_segments(template: &str) -> Vec<Segment> {
    let mut segs = Vec::new();
    let mut buf = String::new();
    let mut chars = template.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '{' {
            if !buf.is_empty() {
                segs.push(Segment::Literal(std::mem::take(&mut buf)));
            }
            let mut name = String::new();
            for nc in chars.by_ref() {
                if nc == '}' {
                    break;
                }
                name.push(nc);
            }
            segs.push(Segment::Placeholder(name));
        } else {
            buf.push(c);
        }
    }
    if !buf.is_empty() {
        segs.push(Segment::Literal(buf));
    }
    segs
}

fn lookup_static(s: &Session, name: &str, template: &str) -> Option<String> {
    match name {
        "patient_id" => s.patient_id.clone(),
        "encounter_id" => s.encounter_id.clone(),
        "prescription_id" | "rx_id" => s.prescription_id.clone(),
        "lab_order_id" => s.lab_order_id.clone(),
        "pharmacy_order_id" => s.pharmacy_order_id.clone(),
        "invoice_id" => s.invoice_id.clone(),
        "admission_id" => s.admission_id.clone(),
        "bed_id" | "location_id" => s.bed_id.clone(),
        "ward_id" => s.ward_id.clone(),
        "user_id" | "employee_id" => s.user_id.clone(),
        "role_id" => s.role_id.clone(),
        "tenant_id" => s.tenant_id.clone(),
        "drug_id" | "catalog_item_id" => s.drug_id.clone(),
        "test_id" | "lab_test_id" => s.lab_test_id.clone(),
        "department_id" | "dept_id" => {
            if template.contains("/ipd/") {
                s.ipd_dept_id.clone()
            } else {
                s.opd_dept_id.clone()
            }
        }
        _ => None,
    }
}

fn static_default(name: &str) -> Option<String> {
    match name {
        "from_date" | "from" => Some(date_n_days_ago(30)),
        "to_date" | "to" => Some(date_n_days_ago(0)),
        "year" => Some(current_year()),
        "period" => Some(format!("{}-Q1", current_year())),
        "month" => Some("01".to_owned()),
        "n" | "limit" | "page" => Some("10".to_owned()),
        _ => None,
    }
}

/// Strip the trailing `/{id}/...` so we can call the parent collection.
/// `/api/lab/orders/{id}/cancel` → `/api/lab/orders`.
fn parent_url_for_id(template: &str) -> Option<String> {
    template
        .split("/{id}")
        .next()
        .or_else(|| template.split("/{_}").next())
        .map(str::to_owned)
        .filter(|s| s.len() > 4 && s != template)
}

/// GET the parent URL and pick `.id` from the first array element, or
/// from a paginated `{ data: [...] }` / `{ results: [...] }` envelope.
async fn lookup_first_id(user: &mut GooseUser, parent: &str) -> Option<String> {
    let value = json_get(user, parent).await.ok().flatten()?;
    extract_first_id(&value)
}

fn extract_first_id(value: &serde_json::Value) -> Option<String> {
    let arr = if let Some(a) = value.as_array() {
        Some(a.clone())
    } else if let Some(obj) = value.as_object() {
        for key in &["data", "results", "items", "rows", "records"] {
            if let Some(arr) = obj.get(*key).and_then(|v| v.as_array()) {
                return arr
                    .first()
                    .and_then(|v| v.get("id"))
                    .and_then(|v| v.as_str())
                    .map(str::to_owned);
            }
        }
        None
    } else {
        None
    };
    arr.as_ref()
        .and_then(|a| a.first())
        .and_then(|v| v.get("id"))
        .and_then(|v| v.as_str())
        .map(str::to_owned)
}

/// Formats the UTC calendar date `n` days before now as `YYYY-MM-DD`.
fn date_n_days_ago(n: i64) -> String {
    let d = (time::OffsetDateTime::now_utc() - time::Duration::days(n)).date();
    format!("{:04}-{:02}-{:02}", d.year(), u8::from(d.month()), d.day())
}

/// Returns the current four-digit UTC year.
fn current_year() -> String {
    format!("{:04}", time::OffsetDateTime::now_utc().year())
}

fn first_id_matching(arr: &[serde_json::Value], needles: &[&str]) -> Option<String> {
    for needle in needles {
        if let Some(hit) = arr.iter().find(|d| {
            d.get("name")
                .and_then(|v| v.as_str())
                .is_some_and(|n| n.to_lowercase().contains(needle))
                || d.get("code")
                    .and_then(|v| v.as_str())
                    .is_some_and(|c| c.to_lowercase().contains(needle))
        }) {
            return hit.get("id").and_then(|v| v.as_str()).map(str::to_owned);
        }
    }
    arr.first()
        .and_then(|d| d.get("id"))
        .and_then(|v| v.as_str())
        .map(str::to_owned)
}

// ── Multi-step Flows ───────────────────────────────────────────

/// Patient → encounter → lab order → fetch detail → cancel.
/// Mirrors the e2e `crud/lab.spec.ts` lifecycle.
async fn lab_order_flow(user: &mut GooseUser) -> TransactionResult {
    let Some(patient_id) = create_patient_inline(user).await? else {
        return Ok(());
    };
    let Some(encounter_id) = create_encounter_inline(user, &patient_id).await? else {
        return Ok(());
    };

    let test_id = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.lab_test_id.clone()
    };
    let Some(test_id) = test_id else {
        return Ok(());
    };

    let order_resp = json_request(
        user,
        GooseMethod::Post,
        "/api/lab/orders",
        Some(&json!({
            "patient_id": patient_id,
            "encounter_id": encounter_id,
            "test_id": test_id,
            "priority": "routine",
        })),
    )
    .await?;
    let Some(order_id) = order_resp
        .as_ref()
        .and_then(|v| v.get("id"))
        .and_then(|v| v.as_str())
        .map(str::to_owned)
    else {
        return Ok(());
    };

    // GET /lab/orders/{id} returns { order, results }
    let _ = json_get(user, &format!("/api/lab/orders/{order_id}")).await?;
    json_put(
        user,
        &format!("/api/lab/orders/{order_id}/cancel"),
        &json!({ "reason": "loadtest" }),
    )
    .await?;
    Ok(())
}

/// Patient → encounter → prescription → pharmacy order → dispense.
async fn pharmacy_dispense_flow(user: &mut GooseUser) -> TransactionResult {
    let Some(patient_id) = create_patient_inline(user).await? else {
        return Ok(());
    };
    let Some(encounter_id) = create_encounter_inline(user, &patient_id).await? else {
        return Ok(());
    };

    let (drug_id, drug_name) = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        let s = session.lock().await;
        (s.drug_id.clone(), s.drug_name.clone())
    };
    let (Some(drug_id), Some(drug_name)) = (drug_id, drug_name) else {
        return Ok(());
    };

    // Prescription
    let rx_resp = json_request(
        user,
        GooseMethod::Post,
        &format!("/api/opd/encounters/{encounter_id}/prescriptions"),
        Some(&json!({
            "items": [{
                "drug_name": drug_name,
                "catalog_item_id": drug_id,
                "dosage": "1 tab",
                "frequency": "TID",
                "duration": "5 days",
                "route": "oral",
            }]
        })),
    )
    .await?;
    let Some(rx_id) = rx_resp
        .as_ref()
        .and_then(|v| v.get("prescription"))
        .and_then(|v| v.get("id"))
        .and_then(|v| v.as_str())
        .map(str::to_owned)
    else {
        return Ok(());
    };

    // Pharmacy order — POST returns { order, items }
    let order_resp = json_request(
        user,
        GooseMethod::Post,
        "/api/pharmacy/orders",
        Some(&json!({
            "patient_id": patient_id,
            "prescription_id": rx_id,
            "encounter_id": encounter_id,
            "dispensing_type": "prescription",
            "items": [{
                "catalog_item_id": drug_id,
                "drug_name": drug_name,
                "quantity": 10,
                "unit_price": 5,
            }]
        })),
    )
    .await?;
    let Some(order_id) = order_resp
        .as_ref()
        .and_then(|v| v.get("order"))
        .and_then(|v| v.get("id"))
        .and_then(|v| v.as_str())
        .map(str::to_owned)
    else {
        return Ok(());
    };

    json_put(
        user,
        &format!("/api/pharmacy/orders/{order_id}/dispense"),
        &json!({}),
    )
    .await?;
    Ok(())
}

/// Patient → encounter → invoice → fetch detail.
async fn billing_invoice_flow(user: &mut GooseUser) -> TransactionResult {
    let Some(patient_id) = create_patient_inline(user).await? else {
        return Ok(());
    };
    let Some(encounter_id) = create_encounter_inline(user, &patient_id).await? else {
        return Ok(());
    };

    let inv_resp = json_request(
        user,
        GooseMethod::Post,
        "/api/billing/invoices",
        Some(&json!({
            "patient_id": patient_id,
            "encounter_id": encounter_id,
        })),
    )
    .await?;
    let Some(inv_id) = inv_resp
        .as_ref()
        .and_then(|v| v.get("id"))
        .and_then(|v| v.as_str())
        .map(str::to_owned)
    else {
        return Ok(());
    };

    let _ = json_get(user, &format!("/api/billing/invoices/{inv_id}")).await?;
    Ok(())
}

/// Patient → IPD admission → fetch detail.
async fn ipd_admission_flow(user: &mut GooseUser) -> TransactionResult {
    let Some(patient_id) = create_patient_inline(user).await? else {
        return Ok(());
    };

    let (ipd_dept_id,) = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        let s = session.lock().await;
        (s.ipd_dept_id.clone(),)
    };
    let Some(ipd_dept_id) = ipd_dept_id else {
        return Ok(());
    };

    // Pick a vacant bed (ignored if none seeded — admission may still 4xx
    // but goose records that as the response under test).
    let bed_id = json_get(user, "/api/ipd/beds/available")
        .await?
        .and_then(|v| v.as_array().cloned())
        .and_then(|arr| arr.first().cloned())
        .and_then(|b| b.get("id").cloned())
        .and_then(|v| v.as_str().map(str::to_owned));

    let body = if let Some(bed) = bed_id {
        json!({
            "patient_id": patient_id,
            "department_id": ipd_dept_id,
            "bed_id": bed,
            "admission_source": "opd",
            "doctor_id": std::env::var("LOADTEST_DOCTOR_ID").ok(),
        })
    } else {
        json!({
            "patient_id": patient_id,
            "department_id": ipd_dept_id,
            "admission_source": "opd",
            "doctor_id": std::env::var("LOADTEST_DOCTOR_ID").ok(),
        })
    };

    // POST returns { encounter, admission }
    let adm_resp =
        json_request(user, GooseMethod::Post, "/api/ipd/admissions", Some(&body)).await?;
    let Some(admission_id) = adm_resp
        .as_ref()
        .and_then(|v| v.get("admission"))
        .and_then(|v| v.get("id"))
        .and_then(|v| v.as_str())
        .map(str::to_owned)
    else {
        return Ok(());
    };

    let _ = json_get(user, &format!("/api/ipd/admissions/{admission_id}")).await?;
    Ok(())
}

// ── Inline helpers (return new resource id without registering as
// their own goose transaction — the underlying request is still
// recorded by goose as `/api/patients` etc.).

async fn create_patient_inline(
    user: &mut GooseUser,
) -> Result<Option<String>, Box<TransactionError>> {
    let id = unique_suffix();
    let body = json!({
        "first_name": format!("Load{}", id % 100_000),
        "last_name": format!("Test{}", id % 100_000),
        "gender": "male",
        "date_of_birth": "1985-06-15",
        "phone": format!("90{:08}", id % 100_000_000),
    });
    let resp = json_request(user, GooseMethod::Post, "/api/patients", Some(&body)).await?;
    Ok(resp
        .and_then(|v| v.get("id").cloned())
        .and_then(|v| v.as_str().map(str::to_owned)))
}

async fn create_encounter_inline(
    user: &mut GooseUser,
    patient_id: &str,
) -> Result<Option<String>, Box<TransactionError>> {
    let opd_dept_id = {
        let session: &Arc<Mutex<Session>> = user.get_session_data_unchecked();
        session.lock().await.opd_dept_id.clone()
    };
    let Some(dept) = opd_dept_id else {
        return Ok(None);
    };
    let resp = json_request(
        user,
        GooseMethod::Post,
        "/api/opd/encounters",
        Some(&json!({
            "patient_id": patient_id,
            "department_id": dept,
            "visit_type": "walk_in",
        })),
    )
    .await?;
    Ok(resp
        .as_ref()
        .and_then(|v| v.get("encounter"))
        .and_then(|v| v.get("id"))
        .and_then(|v| v.as_str())
        .map(str::to_owned))
}

#[cfg(test)]
mod tests {
    use super::{current_year, date_n_days_ago};

    /// Ensures the loadtest date helpers stay in ISO `YYYY-MM-DD` / `YYYY` format.
    #[test]
    fn date_helpers_emit_iso_shapes() {
        let today = date_n_days_ago(0);
        let year = current_year();
        assert_eq!(year.len(), 4);
        assert!(year.bytes().all(|b| b.is_ascii_digit()));
        assert_eq!(today.len(), 10);
        assert!(today.starts_with(&format!("{year}-")));
    }
}
