//! Google Meet REST API v2 transcript pull-back, formatter, and sync route.

use std::{collections::HashMap, time::Duration};

use axum::{Extension, Json, extract::Path, extract::State};
use medbrains_core::{permissions, secrets::SecretError};
use medbrains_health_services::patient::{links::TELE_CONSULTATION, require_access_via};
use medbrains_kernel::{authz::permit, tenant_tx};
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

/// Maximum spoken entries formatted per sync (NASA Power-of-Ten bound).
pub const MAX_TRANSCRIPT_ENTRIES: usize = 500;
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const MEET_API: &str = "https://meet.googleapis.com/v2";
const START_MARK: &str = "--- Google Meet Transcript ---";
const END_MARK: &str = "--- End Google Meet Transcript ---";

/// Structured response for transcript pull-back (`synced`, `not_ready_*`, `not_configured`).
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncTranscriptResponse {
    pub consultation_id: Uuid,
    pub status: String,
    pub entry_count: usize,
    pub truncated: bool,
    pub transcript: Option<String>,
}

/// Fetches the latest Google Meet transcript for `space_or_filter` and formats it.
pub async fn fetch_meet_transcript(
    http: &reqwest::Client,
    api_base: &str,
    id: Uuid,
    tok: &str,
    flt: &str,
) -> Result<SyncTranscriptResponse, AppError> {
    let base = api_base.trim_end_matches('/');
    let q = if flt.contains('=') {
        flt.into()
    } else {
        format!("space.name=\"{flt}\"")
    };
    let u = format!("{base}/conferenceRecords");
    let recs = send_json(http.get(&u).query(&[("filter", &q)]).bearer_auth(tok)).await?;
    let Some(rec) = latest_name(&recs["conferenceRecords"]) else {
        return Ok(status_resp(id, "not_ready_no_conference"));
    };
    let tr_u = format!("{base}/{}/transcripts", rec.trim_start_matches('/'));
    let trs = send_json(http.get(&tr_u).bearer_auth(tok)).await?;
    let Some(tr) = latest_name(&trs["transcripts"]) else {
        return Ok(status_resp(id, "not_ready_no_transcript"));
    };
    let ent_u = format!("{base}/{}/entries?pageSize=500", tr.trim_start_matches('/'));
    let ent = send_json(http.get(&ent_u).bearer_auth(tok)).await?;
    let empty = Vec::new();
    let arr = ent["transcriptEntries"].as_array().unwrap_or(&empty);
    let (text, count, truncated) = format_transcript_entries(arr, MAX_TRANSCRIPT_ENTRIES);
    if text.is_empty() {
        return Ok(status_resp(id, "not_ready_empty"));
    }
    let mut r = status_resp(id, "synced");
    (r.entry_count, r.truncated, r.transcript) = (count, truncated, Some(text));
    Ok(r)
}

/// Sends a prepared HTTP request and parses a successful JSON body.
async fn send_json(req: reqwest::RequestBuilder) -> Result<Value, AppError> {
    let r = req.send().await.map_err(svc_err)?;
    let r = r.error_for_status().map_err(svc_err)?;
    r.json().await.map_err(svc_err)
}

/// Builds a safe Meet `conferenceRecords` filter from `space_name` or `meeting_url`.
pub fn build_conference_filter(
    provider: &str,
    url: Option<&str>,
    space: Option<&str>,
) -> Result<String, AppError> {
    let ok = |s: &str, u: bool| {
        let valid = |b: u8| b.is_ascii_alphanumeric() || b == b'-' || (u && b == b'_');
        !s.is_empty() && s.len() <= 128 && s.bytes().all(valid)
    };
    if let Some(raw) = space.map(str::trim).filter(|s| !s.is_empty()) {
        let valid = raw.strip_prefix("spaces/").is_some_and(|s| ok(s, true));
        return if valid {
            Ok(format!("space.name=\"{raw}\""))
        } else {
            Err(AppError::BadRequest("Invalid space_name".into()))
        };
    }
    let rest = url.and_then(|u| u.trim().strip_prefix("https://meet.google.com/"));
    let seg = rest.and_then(|r| r.split(['?', '#', '/']).next());
    if let Some(c) = seg.filter(|c| ok(c, false)) {
        return Ok(format!("space.meeting_code=\"{c}\""));
    }
    let msg = if provider == "google_meet" {
        "No Meet link"
    } else {
        "Not Google Meet"
    };
    Err(AppError::BadRequest(msg.into()))
}

/// Formats Meet JSON entries chronologically as `Speaker: text` lines, bounded to `max`.
pub fn format_transcript_entries(entries: &[Value], max: usize) -> (String, usize, bool) {
    let mut sorted: Vec<&Value> = entries
        .iter()
        .filter(|e| !e["text"].as_str().unwrap_or_default().trim().is_empty())
        .collect();
    sorted.sort_by_key(|e| e["startTime"].as_str().unwrap_or_default());
    let truncated = sorted.len() > max;
    let (mut map, mut lines) = (HashMap::<&str, String>::new(), Vec::new());
    for e in sorted.into_iter().take(max) {
        let text = e["text"].as_str().unwrap_or_default().trim();
        let p = e["participant"].as_str().unwrap_or_default().trim();
        let spk = if p.is_empty() {
            "Speaker".into()
        } else if !p.starts_with("conferenceRecords/") {
            p.to_owned()
        } else {
            let n = map.len() + 1;
            map.entry(p)
                .or_insert_with(|| format!("Speaker {n}"))
                .clone()
        };
        lines.push(format!("{spk}: {text}"));
    }
    (lines.join("\n"), lines.len(), truncated)
}

/// Merges a pulled transcript into `doctor_notes` idempotently using markers.
pub fn merge_transcript_into_notes(existing: Option<&str>, transcript: &str) -> String {
    let block = format!("{START_MARK}\n{transcript}\n{END_MARK}");
    let cur = existing.unwrap_or_default().trim();
    if let (Some(s), Some(e)) = (cur.find(START_MARK), cur.find(END_MARK))
        && e >= s
    {
        let out = format!("{}{block}{}", &cur[..s], &cur[e + END_MARK.len()..]);
        return out.trim().to_owned();
    }
    if cur.is_empty() {
        block
    } else {
        format!("{cur}\n\n{block}")
    }
}

/// `POST /api/telemedicine/consultations/{id}/sync-transcript` — pulls and saves the Meet transcript.
pub async fn sync_transcript(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
    body: Option<Json<Value>>,
) -> Result<Json<SyncTranscriptResponse>, AppError> {
    let perm = permit(&claims, permissions::opd::visit::UPDATE)?;
    require_access_via(&state, &claims, TELE_CONSULTATION, id).await?;
    let tid = claims.tenant_id;
    let mut tx = tenant_tx(&state.db, &perm).await?;
    let sel = "SELECT provider, meeting_url, doctor_notes FROM tele_consultations WHERE id = $1 AND tenant_id = $2";
    let q = sqlx::query_as::<_, (String, Option<String>, Option<String>)>(sel);
    let row = q
        .bind(id)
        .bind(tid)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(AppError::NotFound)?;
    tx.commit().await?;
    let sp = body.as_ref().and_then(|Json(v)| v["space_name"].as_str());
    let flt = build_conference_filter(&row.0, row.1.as_deref(), sp)?;
    let cb = reqwest::Client::builder().timeout(Duration::from_secs(15));
    let http = cb.build().map_err(svc_err)?;
    let Some(tok) = fetch_oauth_token(&http, &state, tid).await? else {
        return Ok(Json(status_resp(id, "not_configured")));
    };
    let resp = fetch_meet_transcript(&http, MEET_API, id, &tok, &flt).await?;
    if let Some(t) = resp.transcript.as_deref() {
        let merged = merge_transcript_into_notes(row.2.as_deref(), t);
        let mut wtx = tenant_tx(&state.db, &perm).await?;
        let upd = "UPDATE tele_consultations SET doctor_notes = $1, updated_at = now() WHERE id = $2 AND tenant_id = $3";
        let q = sqlx::query(upd).bind(&merged).bind(id).bind(tid);
        q.execute(&mut *wtx).await?;
        wtx.commit().await?;
    }
    Ok(Json(resp))
}

type OptStr = Result<Option<String>, AppError>;

/// Resolves Google OAuth secrets (tenant -> platform fallback) and fetches an access token.
async fn fetch_oauth_token(http: &reqwest::Client, s: &AppState, tid: Uuid) -> OptStr {
    let env = std::env::var("MEDBRAINS_ENV").unwrap_or_else(|_| "dev".into());
    let sr = s.secret_resolver.as_ref();
    let mut form = vec![("grant_type", "refresh_token".to_owned())];
    for (f, k) in [
        ("client_id", "google-client-id"),
        ("client_secret", "google-client-secret"),
        ("refresh_token", "google-refresh-token"),
    ] {
        let mut res = sr.get(&format!("medbrains/{env}/{tid}/{k}")).await;
        if matches!(res, Err(SecretError::NotFound(_))) {
            res = sr.get(&format!("medbrains/{env}/platform/{k}")).await;
        }
        match res {
            Ok(v) => form.push((f, v)),
            Err(SecretError::NotFound(_)) => return Ok(None),
            Err(e) => return Err(svc_err(e)),
        }
    }
    let b = send_json(http.post(TOKEN_URL).form(&form)).await?;
    let tok = b["access_token"].as_str().filter(|x| !x.is_empty());
    Ok(tok.map(str::to_owned))
}

/// Maps upstream HTTP or secret errors to `503 Service Unavailable`.
fn svc_err(e: impl std::fmt::Display) -> AppError {
    AppError::ServiceUnavailable(format!("Google Meet: {e}"))
}

/// Builds a non-synced structured status payload.
fn status_resp(id: Uuid, status: &str) -> SyncTranscriptResponse {
    let mut r = SyncTranscriptResponse::default();
    (r.consultation_id, r.status) = (id, status.into());
    r
}

/// Picks the latest resource `name` from a Meet JSON list (preferring `FILE_GENERATED`).
fn latest_name(list: &Value) -> Option<String> {
    let best = list.as_array()?.iter().filter_map(|i| {
        let n = i["name"].as_str()?.trim();
        let r = u8::from(i["state"] == "FILE_GENERATED") * 2 + u8::from(i["state"] == "ENDED");
        (!n.is_empty()).then_some((r, i["startTime"].as_str().unwrap_or_default(), n))
    });
    let top = best.max_by_key(|&(r, t, _)| (r, t));
    top.map(|(_, _, n)| n.into())
}
