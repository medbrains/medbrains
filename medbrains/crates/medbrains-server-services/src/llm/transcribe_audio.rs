//! India-resident Amazon Transcribe Streaming (`ap-south-1` / `ap-south-2`) for
//! multilingual clinical consultations (Tamil, Hindi, Telugu, Kannada, Malayalam,
//! Marathi, Bengali, Gujarati, Punjabi, and Indian English with code-switching).

use std::collections::HashSet;
use std::time::Duration;

use aws_config::BehaviorVersion;
use aws_credential_types::provider::ProvideCredentials as _;
use chrono::Utc;
use futures::{SinkExt as _, StreamExt as _};
use medbrains_server_core::error::AppError;
use serde::Deserialize;
use tokio_tungstenite::tungstenite::Message;

use super::INDIA_REGIONS;
use super::transcribe_wire::{
    decode_event_payload, encode_audio_event, extract_wav_pcm, presign_transcribe_url,
};

// world-ok: AWS Transcribe BCP-47 speech language option
const DEFAULT_LANGUAGE_OPTIONS: &str = "ta-IN,en-IN";
const MAX_AUDIO_BYTES: usize = 24 * 1024 * 1024;
const PCM_CHUNK_BYTES: usize = 8_192;
const STREAM_TIMEOUT: Duration = Duration::from_secs(120);

const ALLOWED_LANGUAGES: [&str; 10] = [
    // world-ok: AWS Transcribe BCP-47 speech language allow-list for Indic consultations
    "ta-IN", "en-IN", "hi-IN", "te-IN", "kn-IN", "ml-IN", "mr-IN", "bn-IN", "gu-IN", "pa-IN",
];

#[derive(Deserialize)]
struct TranscriptEnvelope {
    #[serde(rename = "Transcript")]
    transcript: Option<TranscriptBody>,
}

#[derive(Deserialize)]
struct TranscriptBody {
    #[serde(rename = "Results", default)]
    results: Vec<TranscriptResult>,
}

#[derive(Deserialize)]
struct TranscriptResult {
    #[serde(rename = "IsPartial", default)]
    is_partial: bool,
    #[serde(rename = "Alternatives", default)]
    alternatives: Vec<TranscriptAlt>,
}

#[derive(Deserialize)]
struct TranscriptAlt {
    #[serde(rename = "Transcript", default)]
    transcript: String,
    #[serde(rename = "Items", default)]
    items: Vec<TranscriptItem>,
}

#[derive(Deserialize)]
struct TranscriptItem {
    #[serde(rename = "Speaker")]
    speaker: Option<String>,
}

/// Validates and normalizes a comma-separated list of Indian language codes (e.g. `"ta-IN,en-IN"`).
#[must_use]
pub fn normalize_language_options(raw: Option<&str>) -> Vec<&'static str> {
    let mut out = Vec::new();
    for part in raw.unwrap_or(DEFAULT_LANGUAGE_OPTIONS).split(',') {
        let trimmed = part.trim();
        if let Some(&code) = ALLOWED_LANGUAGES.iter().find(|&&c| c == trimmed)
            && !out.contains(&code)
        {
            out.push(code);
        }
        if out.len() >= 3 {
            break;
        }
    }
    if out.is_empty() {
        // world-ok: AWS Transcribe fallback BCP-47 pair
        out.extend(["ta-IN", "en-IN"]);
    }
    out
}

/// Resolves the India AWS Transcribe region (`ap-south-1` default), refusing regions outside India.
///
/// # Errors
/// Returns `ServiceUnavailable` if the configured region is outside [`INDIA_REGIONS`].
pub fn india_transcribe_region(raw: Option<&str>) -> Result<String, AppError> {
    let region = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("ap-south-1");
    if INDIA_REGIONS.contains(&region) {
        Ok(region.to_owned())
    } else {
        Err(AppError::ServiceUnavailable(format!(
            "Transcribe refused: region '{region}' is outside India"
        )))
    }
}

/// Formats collected speaker segments into a clean verbatim transcript.
fn format_segments(segments: &[(Option<String>, String)]) -> String {
    let distinct: HashSet<&str> = segments
        .iter()
        .filter_map(|(spk, _)| spk.as_deref())
        .collect();
    let multi = distinct.len() > 1;
    let mut lines = Vec::new();
    for (spk, text) in segments {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            continue;
        }
        if multi {
            let label = spk
                .as_deref()
                .and_then(|s| s.parse::<u32>().ok())
                .map_or_else(|| "Speaker".to_owned(), |n| format!("Speaker {}", n + 1));
            lines.push(format!("{label}: {trimmed}"));
        } else {
            lines.push(trimmed.to_owned());
        }
    }
    lines.join("\n")
}

/// Streams 16 kHz mono 16-bit WAV/PCM audio to India-resident AWS Transcribe Streaming.
///
/// # Errors
/// Returns `BadRequest` for empty/oversized audio or `ServiceUnavailable` on AWS/network failure.
pub async fn transcribe_aws_streaming(
    audio: &[u8],
    language_options: Option<&str>,
) -> Result<String, AppError> {
    if audio.is_empty() || audio.len() > MAX_AUDIO_BYTES {
        return Err(AppError::BadRequest(
            "Audio recording size out of bounds".to_owned(),
        ));
    }
    let env_region = std::env::var("TRANSCRIBE_REGION")
        .ok()
        .or_else(|| std::env::var("BEDROCK_REGION").ok());
    let region = india_transcribe_region(env_region.as_deref())?;
    let langs = normalize_language_options(language_options);

    let cfg = aws_config::defaults(BehaviorVersion::latest())
        .region(aws_config::Region::new(region.clone()))
        .load()
        .await;
    let provider = cfg.credentials_provider().ok_or_else(|| {
        AppError::ServiceUnavailable("AWS credentials not configured for Transcribe".to_owned())
    })?;
    let creds = provider.provide_credentials().await.map_err(|err| {
        AppError::ServiceUnavailable(format!("AWS credentials unavailable: {err}"))
    })?;

    let url = presign_transcribe_url(
        &region,
        creds.access_key_id(),
        creds.secret_access_key(),
        creds.session_token(),
        &langs,
        Utc::now(),
    );
    let pcm = extract_wav_pcm(audio).to_vec();
    tokio::time::timeout(STREAM_TIMEOUT, run_ws_stream(url, pcm))
        .await
        .map_err(|_| AppError::ServiceUnavailable("AWS Transcribe stream timed out".to_owned()))?
}

/// Executes the WebSocket audio upload and transcript receive loop.
async fn run_ws_stream(url: String, pcm: Vec<u8>) -> Result<String, AppError> {
    let (ws, _) = tokio_tungstenite::connect_async(&url)
        .await
        .map_err(|err| {
            AppError::ServiceUnavailable(format!("AWS Transcribe connect failed: {err}"))
        })?;
    let (mut sink, mut stream) = ws.split();

    let send_task = tokio::spawn(async move {
        for chunk in pcm.chunks(PCM_CHUNK_BYTES) {
            if sink
                .send(Message::Binary(encode_audio_event(chunk)))
                .await
                .is_err()
            {
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let _ = sink.send(Message::Binary(encode_audio_event(&[]))).await;
    });

    let mut segments: Vec<(Option<String>, String)> = Vec::new();
    while let Some(msg) = stream.next().await {
        let Ok(Message::Binary(raw)) = msg else {
            continue;
        };
        let Some((msg_type, payload)) = decode_event_payload(&raw) else {
            continue;
        };
        if msg_type == "exception" {
            let detail = String::from_utf8_lossy(payload);
            tracing::warn!(%detail, "aws transcribe stream exception");
            return Err(AppError::ServiceUnavailable(
                "AWS Transcribe returned a stream error".to_owned(),
            ));
        }
        collect_final_segments(payload, &mut segments);
    }
    let _ = send_task.await;
    Ok(format_segments(&segments))
}

/// Appends non-partial transcript alternatives from one EventStream JSON payload.
fn collect_final_segments(payload: &[u8], segments: &mut Vec<(Option<String>, String)>) {
    let Ok(env) = serde_json::from_slice::<TranscriptEnvelope>(payload) else {
        return;
    };
    if let Some(body) = env.transcript {
        for res in body.results {
            if !res.is_partial
                && let Some(alt) = res.alternatives.into_iter().next()
            {
                let spk = alt.items.into_iter().find_map(|i| i.speaker);
                segments.push((spk, alt.transcript));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use chrono::TimeZone as _;

    use super::super::transcribe_wire::{
        decode_event_payload, encode_audio_event, extract_wav_pcm, presign_transcribe_url,
    };
    use super::{india_transcribe_region, normalize_language_options};

    #[test]
    fn normalizes_allowlisted_indian_language_options() {
        assert_eq!(normalize_language_options(None), vec!["ta-IN", "en-IN"]);
        assert_eq!(
            normalize_language_options(Some("hi-IN,en-IN,evil-XX")),
            vec!["hi-IN", "en-IN"]
        );
        assert_eq!(normalize_language_options(Some("en-IN")), vec!["en-IN"]);
    }

    #[test]
    fn refuses_non_india_transcribe_regions() {
        assert_eq!(
            india_transcribe_region(Some("ap-south-1")).ok().as_deref(),
            Some("ap-south-1")
        );
        assert!(india_transcribe_region(Some("us-east-1")).is_err());
    }

    #[test]
    fn extracts_pcm_payload_from_wav_container() {
        let mut wav = Vec::new();
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&40u32.to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&[0u8; 16]);
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&4u32.to_le_bytes());
        wav.extend_from_slice(&[1, 2, 3, 4]);
        assert_eq!(extract_wav_pcm(&wav), &[1, 2, 3, 4]);
    }

    #[test]
    fn encodes_and_decodes_event_stream_audio_frame() {
        let frame = encode_audio_event(b"pcm-sample");
        let parsed = decode_event_payload(&frame);
        assert_eq!(parsed, Some(("event".to_owned(), b"pcm-sample".as_slice())));
    }

    #[test]
    fn presigns_india_websocket_url_for_tamil_english() {
        let Some(ts) = chrono::Utc.with_ymd_and_hms(2026, 12, 9, 10, 0, 0).single() else {
            return;
        };
        let url = presign_transcribe_url(
            "ap-south-1",
            "AKIA",
            "SECRET",
            None,
            &["ta-IN", "en-IN"],
            ts,
        );
        assert!(url.starts_with("wss://transcribestreaming.ap-south-1.amazonaws.com:8443/"));
        assert!(url.contains("identify-multiple-languages=true"));
        assert!(url.contains("language-options=ta-IN%2Cen-IN"));
        assert!(url.contains("show-speaker-label=true"));
    }
}
