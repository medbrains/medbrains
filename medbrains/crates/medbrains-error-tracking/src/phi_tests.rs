//! Proof that patient data never reaches an error report: synthetic errors full
//! of a patient's identifiers go through the real SDK and the real scrubbing
//! transport, and the serialized envelopes are searched for every one of them.

use std::sync::Arc;

use sentry::protocol::{Breadcrumb, Event, Exception, Map, Request, User, Value};
use sentry::test::TestTransport;
use sentry::{ClientOptions, Hub, Level, Scope, Transport};
use tracing_subscriber::layer::SubscriberExt;

use crate::browser::scrub_browser_envelope;
use crate::config::Settings;
use crate::envelope::scrubbing;
use crate::sdk::client_options;

type TestResult = Result<(), Box<dyn std::error::Error>>;

const NAME: &str = "Ramesh Kumar Iyer";
const UHID: &str = "MB-2026-000123";
const PHONE: &str = "9876543210";
const AADHAAR: &str = "2345 6789 0123";
const EMAIL: &str = "ramesh.iyer@example.com";
const IP: &str = "203.0.113.9";
const JWT: &str = "eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJlX3Rlc3Q";
const TENANT: &str = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";

/// Every fragment a report could leak a patient through.
const NEEDLES: [&str; 14] = [
    "Ramesh",
    "Iyer",
    UHID,
    "000123",
    PHONE,
    AADHAAR,
    "234567890123",
    EMAIL,
    IP,
    "q=Ramesh",
    "diabetes",
    "sess-cookie-value",
    "eyJhbGci",
    "c2lnbmF0dXJl",
];

fn assert_clean(serialized: &str) {
    for needle in NEEDLES {
        assert!(
            !serialized.contains(needle),
            "`{needle}` leaked into:\n{serialized}"
        );
    }
}

fn settings() -> Result<Settings, Box<dyn std::error::Error>> {
    let lookup = |key: &str| match key {
        "SENTRY_DSN" => Some("http://abc123@127.0.0.1:8180/1".to_owned()),
        "SENTRY_RELEASE" => Some("4f2a9c1d0b3e".to_owned()),
        _ => None,
    };
    Settings::from_lookup(lookup)?.ok_or_else(|| "expected settings".into())
}

fn serialized(transport: &TestTransport) -> Result<String, std::io::Error> {
    let mut out = Vec::new();
    for envelope in transport.fetch_and_clear_envelopes() {
        envelope.to_writer(&mut out)?;
    }
    Ok(String::from_utf8_lossy(&out).into_owned())
}

fn patient_error_event() -> Result<Event<'static>, Box<dyn std::error::Error>> {
    let message = format!(
        "could not save patient '{NAME}' (Mr. {NAME}) UHID {UHID}, phone {PHONE}, \
         aadhaar {AADHAAR}, email {EMAIL}, token {JWT}: Key (phone)=({PHONE}) already exists"
    );
    let mut extra = Map::new();
    extra.insert("patient".to_owned(), Value::String(NAME.to_owned()));
    Ok(Event {
        level: Level::Error,
        message: Some(message.clone()),
        exception: vec![Exception {
            ty: "PatientSaveError".to_owned(),
            value: Some(message),
            ..Exception::default()
        }]
        .into(),
        request: Some(Request {
            url: Some(format!("https://hims.example.in/api/patients/{UHID}?q=Ramesh").parse()?),
            method: Some("POST".to_owned()),
            data: Some(format!(
                "{{\"name\":\"{NAME}\",\"diagnosis\":\"diabetes\"}}"
            )),
            query_string: Some("q=Ramesh".to_owned()),
            cookies: Some("mb_session=sess-cookie-value".to_owned()),
            headers: Map::from([(
                "Authorization".to_owned(),
                "Bearer sess-cookie-value".to_owned(),
            )]),
            ..Request::default()
        }),
        extra,
        ..Event::default()
    })
}

#[test]
fn a_server_error_full_of_patient_data_leaves_with_none_of_it() -> TestResult {
    let transport = TestTransport::new();
    let sink: Arc<dyn Transport> = Arc::<TestTransport>::clone(&transport);
    let factory = move |_: &ClientOptions| scrubbing(Arc::clone(&sink));
    let client = Arc::new(sentry::Client::from(client_options(
        &settings()?,
        Arc::new(factory),
    )));
    let hub = Arc::new(Hub::new(
        Some(Arc::clone(&client)),
        Arc::new(Scope::default()),
    ));
    let event = patient_error_event()?;

    Hub::run(hub, || {
        sentry::configure_scope(|scope| {
            scope.set_user(Some(User {
                id: Some("8f14e45fceea167a5a36dedd4bea2543".to_owned()),
                email: Some(EMAIL.to_owned()),
                username: Some(NAME.to_owned()),
                ip_address: IP.parse().ok(),
                ..User::default()
            }));
            scope.set_tag("patient_phone", PHONE);
            scope.set_tag("tenant_id", TENANT);
            scope.set_tag("role", "doctor");
        });
        sentry::add_breadcrumb(Breadcrumb {
            message: Some(format!("searched for {NAME} / {PHONE}")),
            data: Map::from([("body".to_owned(), Value::String(NAME.to_owned()))]),
            ..Breadcrumb::default()
        });
        // The path most production errors take: an ERROR log line.
        let subscriber = tracing_subscriber::registry().with(crate::tracing_layer());
        tracing::subscriber::with_default(subscriber, || {
            tracing::error!(patient = NAME, uhid = UHID, "lookup failed for {PHONE}");
        });
        sentry::capture_event(event);
    });
    client.flush(None);

    let sent = serialized(&transport)?;
    assert!(
        sent.contains("PatientSaveError"),
        "the error itself must still be reported"
    );
    assert!(
        sent.contains("8f14e45fceea167a5a36dedd4bea2543"),
        "the opaque user hash survives"
    );
    assert!(sent.contains(TENANT), "the tenant tag survives, for triage");
    assert_clean(&sent);
    Ok(())
}

#[test]
fn a_browser_envelope_full_of_patient_data_is_forwarded_with_none_of_it() -> TestResult {
    let header = r#"{"event_id":"9ec79c33ec9942ab8353589fcb2e04dc","dsn":"https://k@errors.example/1","sent_at":"2026-10-25T07:00:00Z"}"#;
    let event = serde_json::json!({
        "event_id": "9ec79c33ec9942ab8353589fcb2e04dc",
        "level": "error",
        "platform": "javascript",
        "exception": {"values": [{"type": "TypeError",
            "value": format!("Cannot read 'x' of {NAME} {PHONE} with {JWT}")}]},
        "request": {"url": format!("https://hims.example.in/patients/{UHID}?q=Ramesh"),
            "headers": {"Cookie": "mb_session=sess-cookie-value"}},
        "user": {"id": "8f14e45fceea167a5a36dedd4bea2543", "email": EMAIL, "ip_address": IP},
        "breadcrumbs": {"values": [{"category": "ui.input", "message": format!("input {NAME}"),
            "data": {"value": AADHAAR}},
            {"category": "fetch", "data": {"method": "GET", "status_code": 500,
                "url": format!("/api/patients/search?q=Ramesh&phone={PHONE}")}}]},
        "extra": {"diagnosis": "diabetes", "error": "failed for patient alex smith"},
        "tags": {"url": format!("https://hims.example.in/patients/{UHID}?q=Ramesh")}
    });
    let session = serde_json::json!({"sid": "7ec79c33ec9942ab8353589fcb2e04dc",
        "did": EMAIL, "started": "2026-10-25T07:00:00Z", "status": "ok", "errors": 1,
        "attrs": {"release": "4f2a9c1d0b3e", "ip_address": IP}});
    let body =
        format!("{header}\n{{\"type\":\"event\"}}\n{event}\n{{\"type\":\"session\"}}\n{session}\n");

    let forwarded = scrub_browser_envelope(body.as_bytes()).ok_or("envelope was refused")?;
    let forwarded = String::from_utf8(forwarded)?;
    assert!(
        forwarded.contains("TypeError"),
        "the error itself must still be forwarded"
    );
    assert!(
        forwarded.contains("/patients/:id"),
        "the path stays, the UHID goes"
    );
    assert!(
        !forwarded.contains("errors.example"),
        "the browser's DSN is not passed on"
    );
    assert!(
        !forwarded.contains("alex smith"),
        "browser extra.error must never be promoted into event.message"
    );
    assert_clean(&forwarded);
    Ok(())
}

#[test]
fn something_that_is_not_an_envelope_is_refused() {
    assert!(scrub_browser_envelope(b"not an envelope").is_none());
}

/// Real envelopes from `@sentry/react` 11.6 (captured from this app, with a
/// synthetic patient in the error): a bare-array breadcrumbs list and an
/// `unhandled` session status, both of which the protocol types refuse.
#[test]
fn real_react_sdk_envelopes_are_kept_and_cleaned() -> TestResult {
    let event = scrub_browser_envelope(include_bytes!("fixtures/react-11-event.envelope"))
        .ok_or("event envelope refused")?;
    let event = String::from_utf8(event)?;
    assert!(event.contains(r#""type":"event""#), "{event}");
    assert!(event.contains("\"Error\""), "the error type survives");
    assert_clean(&event);

    let session = scrub_browser_envelope(include_bytes!("fixtures/react-11-session.envelope"))
        .ok_or("session envelope refused")?;
    let session = String::from_utf8(session)?;
    assert!(
        session.contains("unhandled"),
        "the status passes through for release health"
    );
    assert!(!session.contains("HeadlessChrome"), "no user agent");
    Ok(())
}

/// A public verify link is the whole credential for its check; the URL an
/// error report carries must not hold it, whatever digits the token has.
#[test]
fn a_verify_token_in_a_request_url_is_removed() {
    let token = "abcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd";
    let scrubbed = crate::scrub::scrub_url(&format!(
        "https://h.example/api/public/signatures/verify/{token}"
    ));
    assert_eq!(
        scrubbed,
        "https://h.example/api/public/signatures/verify/:id"
    );
}

/// Regression for MEDBRAINS-9: `tracing::error!(%error, "...")` must preserve the
/// scrubbed error cause in Sentry instead of dropping it when `extra`/tracing fields
/// are cleared, while still scrubbing every patient identifier out of `%error`.
#[test]
fn tracing_error_field_survives_scrubbed_without_phi() -> TestResult {
    let transport = TestTransport::new();
    let sink: Arc<dyn Transport> = Arc::<TestTransport>::clone(&transport);
    let factory = move |_: &ClientOptions| scrubbing(Arc::clone(&sink));
    let client = Arc::new(sentry::Client::from(client_options(
        &settings()?,
        Arc::new(factory),
    )));
    let hub = Arc::new(Hub::new(
        Some(Arc::clone(&client)),
        Arc::new(Scope::default()),
    ));

    Hub::run(hub, || {
        let subscriber = tracing_subscriber::registry().with(crate::tracing_layer());
        tracing::subscriber::with_default(subscriber, || {
            let db_err = format!(
                "pool timed out while updating patient {NAME} UHID {UHID} phone {PHONE} email {EMAIL} token {JWT}"
            );
            tracing::error!(error = %db_err, "nurse call escalation pass failed");
            tracing::error!(
                error = "failed for patient alex smith",
                "unrecognized diagnostic fails closed"
            );
        });
    });
    client.flush(None);

    let sent = serialized(&transport)?;
    assert!(
        sent.contains("nurse call escalation pass failed: pool timed out"),
        "vetted error detail must survive in Sentry message:\n{sent}"
    );
    assert!(
        sent.contains("unrecognized diagnostic fails closed") && !sent.contains("alex smith"),
        "unvetted free-form error text must fail closed without leaking lowercase names:\n{sent}"
    );
    assert_clean(&sent);
    Ok(())
}

/// Verifies INFO events become scrubbed breadcrumbs (not standalone error events)
/// while ERROR events are emitted through `ScrubbingHttp` with breadcrumbs attached.
#[test]
fn info_logs_are_breadcrumbs_only_and_error_logs_carry_them_scrubbed() -> TestResult {
    let transport = TestTransport::new();
    let sink: Arc<dyn Transport> = Arc::<TestTransport>::clone(&transport);
    let factory = move |_: &ClientOptions| scrubbing(Arc::clone(&sink));
    let client = Arc::new(sentry::Client::from(client_options(
        &settings()?,
        Arc::new(factory),
    )));
    let hub = Arc::new(Hub::new(
        Some(Arc::clone(&client)),
        Arc::new(Scope::default()),
    ));

    Hub::run(hub, || {
        let subscriber = tracing_subscriber::registry().with(crate::tracing_layer());
        tracing::subscriber::with_default(subscriber, || {
            tracing::info!(
                patient = NAME,
                phone = PHONE,
                "info breadcrumb before error"
            );
            tracing::error!(uhid = UHID, "error event after breadcrumb");
        });
    });
    client.flush(None);

    let sent = serialized(&transport)?;
    assert!(
        sent.contains("error event after breadcrumb"),
        "ERROR log must produce a Sentry error event:\n{sent}"
    );
    assert!(
        sent.contains("info breadcrumb before error"),
        "INFO log must attach as a breadcrumb on the error event:\n{sent}"
    );
    assert_eq!(
        sent.matches("\"type\":\"event\"").count(),
        1,
        "INFO log must not emit its own Sentry error event:\n{sent}"
    );
    assert_clean(&sent);
    Ok(())
}
