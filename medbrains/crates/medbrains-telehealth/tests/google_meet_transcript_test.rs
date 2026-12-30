//! Unit + wiremock integration tests for Google Meet transcript sync.
#![allow(clippy::expect_used, clippy::unwrap_used, clippy::panic)]

use std::time::Duration;

use medbrains_telehealth::google_meet_transcript::{
    SyncTranscriptResponse, build_conference_filter, fetch_meet_transcript,
    format_transcript_entries, merge_transcript_into_notes,
};
use serde_json::json;
use uuid::Uuid;
use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

/// Builds a fast test HTTP client for wiremock requests.
fn test_http() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .expect("http client")
}

#[test]
fn build_conference_filter_validates_space_name_and_meeting_url() {
    let sp = build_conference_filter("google_meet", None, Some("spaces/abc_123")).expect("space");
    assert_eq!(sp, "space.name=\"spaces/abc_123\"");
    let url = Some("https://meet.google.com/abc-defg-hij?authuser=0");
    let mc = build_conference_filter("google_meet", url, None).expect("code");
    assert_eq!(mc, "space.meeting_code=\"abc-defg-hij\"");
    assert!(build_conference_filter("google_meet", None, Some("spaces/a\" OR 1=1")).is_err());
    assert!(
        build_conference_filter("google_meet", Some("https://meet.google.com/../etc"), None)
            .is_err()
    );
    assert!(build_conference_filter("jitsi", Some("https://meet.jit.si/x"), None).is_err());
}

#[test]
fn format_transcript_entries_sorts_labels_and_bounds_count() {
    let entries = vec![
        json!({
            "participant": "conferenceRecords/r1/participants/p2",
            "text": "  I have had a mild fever for two days. ",
            "startTime": "2026-12-26T05:01:10Z"
        }),
        json!({
            "participant": "Dr. Priya Nair",
            "text": "Good morning, what brings you in today?",
            "startTime": "2026-12-26T05:01:00Z"
        }),
        json!({
            "participant": "conferenceRecords/r1/participants/p3",
            "text": "   ",
            "startTime": "2026-12-26T05:01:15Z"
        }),
        json!({
            "participant": "conferenceRecords/r1/participants/p3",
            "text": "Any cough or breathlessness?",
            "startTime": "2026-12-26T05:01:20Z"
        }),
    ];

    let (text, count, truncated) = format_transcript_entries(&entries, 2);
    assert_eq!(count, 2);
    assert!(truncated);
    assert_eq!(
        text,
        "Dr. Priya Nair: Good morning, what brings you in today?\nSpeaker 1: I have had a mild fever for two days."
    );
}

#[test]
fn merge_transcript_into_notes_preserves_notes_and_is_idempotent() {
    let only = merge_transcript_into_notes(None, "Dr. A: Welcome");
    assert_eq!(
        only,
        "--- Google Meet Transcript ---\nDr. A: Welcome\n--- End Google Meet Transcript ---"
    );
    let first = merge_transcript_into_notes(Some("BP 120/80"), "Dr. A: Hello");
    assert!(first.starts_with("BP 120/80\n\n--- Google Meet Transcript ---"));
    assert!(first.contains("Dr. A: Hello"));

    let updated = merge_transcript_into_notes(Some(&first), "Dr. A: Hello\nPatient: Hi");
    assert_eq!(updated.matches("--- Google Meet Transcript ---").count(), 1);
    assert!(updated.contains("BP 120/80"));
    assert!(updated.contains("Patient: Hi"));
    let with_tail = format!("{first}\n\nFollow-up in 1 week");
    let replaced = merge_transcript_into_notes(Some(&with_tail), "Dr. A: Updated");
    assert!(replaced.contains("BP 120/80") && replaced.contains("Follow-up in 1 week"));
}

#[tokio::test]
async fn fetch_latest_transcript_pulls_records_transcripts_and_entries() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords"))
        .and(query_param("filter", "space.name=\"spaces/space42\""))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "conferenceRecords": [
                { "name": "conferenceRecords/old", "startTime": "2026-12-25T10:00:00Z" },
                { "name": "conferenceRecords/latest", "startTime": "2026-12-26T10:00:00Z" }
            ]
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords/latest/transcripts"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "transcripts": [{
                "name": "conferenceRecords/latest/transcripts/tr1",
                "state": "FILE_GENERATED",
                "startTime": "2026-12-26T10:00:05Z"
            }]
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords/latest/transcripts/tr1/entries"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "transcriptEntries": [
                {
                    "participant": "conferenceRecords/latest/participants/pat",
                    "text": "My throat hurts since yesterday.",
                    "startTime": "2026-12-26T10:01:10Z"
                },
                {
                    "participant": "conferenceRecords/latest/participants/doc",
                    "text": "Hello Arjun, tell me your symptoms.",
                    "startTime": "2026-12-26T10:01:02Z"
                }
            ]
        })))
        .mount(&server)
        .await;

    let consult_id = Uuid::new_v4();
    let uri = server.uri();
    let outcome = fetch_meet_transcript(&test_http(), &uri, consult_id, "tok-1", "spaces/space42")
        .await
        .expect("transcript sync");
    assert_eq!(
        outcome,
        SyncTranscriptResponse {
            consultation_id: consult_id,
            status: "synced".to_owned(),
            entry_count: 2,
            truncated: false,
            transcript: Some(
                "Speaker 1: Hello Arjun, tell me your symptoms.\nSpeaker 2: My throat hurts since yesterday."
                    .to_owned()
            ),
        }
    );
}

#[tokio::test]
async fn fetch_latest_transcript_returns_not_ready_when_no_records() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(&server)
        .await;

    let consult_id = Uuid::new_v4();
    let uri = server.uri();
    let outcome = fetch_meet_transcript(&test_http(), &uri, consult_id, "tok", "spaces/pending1")
        .await
        .expect("not ready outcome");
    assert_eq!(outcome.consultation_id, consult_id);
    assert_eq!(outcome.status, "not_ready_no_conference");
    assert!(outcome.transcript.is_none());
}

#[tokio::test]
async fn fetch_latest_transcript_returns_not_ready_when_no_transcripts() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "conferenceRecords": [{ "name": "conferenceRecords/r1", "startTime": "2026-12-26T10:00:00Z" }]
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords/r1/transcripts"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(&server)
        .await;

    let uri = server.uri();
    let outcome =
        fetch_meet_transcript(&test_http(), &uri, Uuid::new_v4(), "tok", "spaces/pending2")
            .await
            .expect("not ready outcome");
    assert_eq!(outcome.status, "not_ready_no_transcript");
    assert!(outcome.transcript.is_none());
}

#[tokio::test]
async fn fetch_latest_transcript_returns_not_ready_when_entries_empty() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "conferenceRecords": [{ "name": "conferenceRecords/r2", "startTime": "2026-12-26T10:00:00Z" }]
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords/r2/transcripts"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "transcripts": [{ "name": "conferenceRecords/r2/transcripts/t2", "state": "FILE_GENERATED" }]
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/conferenceRecords/r2/transcripts/t2/entries"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "transcriptEntries": [] })))
        .mount(&server)
        .await;

    let uri = server.uri();
    let flt = "space.meeting_code=\"abc-defg-hij\"";
    let outcome = fetch_meet_transcript(&test_http(), &uri, Uuid::new_v4(), "tok", flt)
        .await
        .expect("empty transcript");
    assert_eq!(outcome.status, "not_ready_empty");
    assert!(outcome.transcript.is_none());
}

#[test]
fn format_transcript_entries_handles_empty_speaker_and_preserves_order() {
    let entries = vec![
        json!({ "participant": "", "text": "Hello", "startTime": "2026-12-26T05:00:00Z" }),
        json!({ "participant": "Dr. Rao", "text": "Hi", "startTime": "2026-12-26T05:00:05Z" }),
    ];
    let (text, count, truncated) = format_transcript_entries(&entries, 10);
    assert_eq!((count, truncated), (2, false));
    assert_eq!(text, "Speaker: Hello\nDr. Rao: Hi");
}
