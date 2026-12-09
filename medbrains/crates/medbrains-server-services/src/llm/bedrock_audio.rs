//! India-resident Amazon Bedrock Converse audio transcription (Voxtral) for cloud dictation.
//!
//! Uses [`super::bedrock_base_url`] so every call stays strictly inside `ap-south-1` /
//! `ap-south-2`, authenticated with `BEDROCK_API_KEY`. Defaults to
//! `mistral.voxtral-small-24b-2507` (overridable via `BEDROCK_VOICE_MODEL`).

use std::sync::OnceLock;
use std::time::Duration;

use base64::Engine as _;
use medbrains_server_core::error::AppError;
use serde::Deserialize;
use serde_json::json;

const DEFAULT_VOICE_MODEL: &str = "mistral.voxtral-small-24b-2507";
const VOICE_TIMEOUT: Duration = Duration::from_secs(90);
const MAX_AUDIO_BYTES: usize = 24 * 1024 * 1024;
const TRANSCRIBE_PROMPT: &str = "Transcribe the doctor's spoken clinical consultation verbatim. \
    Output only the exact spoken words with normal punctuation. If the audio is silent or contains \
    no speech, output an empty string.";

#[derive(Deserialize)]
struct ConverseResponse {
    output: Option<ConverseOutput>,
}

#[derive(Deserialize)]
struct ConverseOutput {
    message: Option<ConverseMessage>,
}

#[derive(Deserialize)]
struct ConverseMessage {
    content: Option<Vec<ConverseBlock>>,
}

#[derive(Deserialize)]
struct ConverseBlock {
    text: Option<String>,
}

/// Maps a MIME content-type header to the audio format tag Bedrock Voxtral accepts (`wav` or `mp3`).
#[must_use]
pub fn bedrock_audio_format(content_type: &str) -> Option<&'static str> {
    let base = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    match base.as_str() {
        "audio/wav" | "audio/x-wav" | "audio/wave" | "audio/vnd.wave" => Some("wav"),
        "audio/mpeg" | "audio/mp3" => Some("mp3"),
        _ => None,
    }
}

/// Derives the Bedrock Converse endpoint URL for `model_id` from an already-validated India base URL.
#[must_use]
pub fn converse_url(openai_base: &str, model_id: &str) -> String {
    let host_root = openai_base
        .trim_end_matches('/')
        .trim_end_matches("/openai/v1");
    format!("{host_root}/model/{model_id}/converse")
}

/// Transcribes `audio` bytes via Mumbai Amazon Bedrock Converse API (`mistral.voxtral-small-24b-2507`).
///
/// # Errors
/// Returns `AppError::ServiceUnavailable` if Bedrock is unconfigured or outside India,
/// or `AppError::BadRequest` for unsupported audio formats or empty/oversized payloads.
pub async fn transcribe_bedrock_audio(
    audio: &[u8],
    content_type: &str,
    model_override: Option<&str>,
) -> Result<String, AppError> {
    if audio.is_empty() || audio.len() > MAX_AUDIO_BYTES {
        return Err(AppError::BadRequest(
            "Audio recording size out of bounds".to_owned(),
        ));
    }
    let format = bedrock_audio_format(content_type).ok_or_else(|| {
        AppError::BadRequest(
            "Bedrock Voxtral accepts audio/wav or audio/mpeg recordings".to_owned(),
        )
    })?;
    let api_key = std::env::var("BEDROCK_API_KEY")
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
        .ok_or_else(|| {
            AppError::ServiceUnavailable("BEDROCK_API_KEY is not configured".to_owned())
        })?;
    let base = super::bedrock_base_url()?;
    let model = model_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .or_else(|| {
            std::env::var("BEDROCK_VOICE_MODEL")
                .ok()
                .filter(|s| !s.trim().is_empty())
        })
        .unwrap_or_else(|| DEFAULT_VOICE_MODEL.to_owned());
    let url = converse_url(&base, &model);
    let b64 = base64::engine::general_purpose::STANDARD.encode(audio);
    let body = json!({
        "messages": [{
            "role": "user",
            "content": [
                { "audio": { "format": format, "source": { "bytes": b64 } } },
                { "text": TRANSCRIBE_PROMPT }
            ]
        }],
        "inferenceConfig": { "maxTokens": 2048, "temperature": 0.0 }
    });
    let resp = http_client()?
        .post(&url)
        .bearer_auth(api_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| AppError::ServiceUnavailable(format!("Bedrock voice request failed: {e}")))?;
    if !resp.status().is_success() {
        return Err(AppError::ServiceUnavailable(format!(
            "Bedrock voice returned HTTP {}",
            resp.status().as_u16()
        )));
    }
    let parsed: ConverseResponse = resp.json().await.map_err(|_| {
        AppError::ServiceUnavailable("Bedrock voice returned invalid JSON".to_owned())
    })?;
    Ok(extract_text(parsed))
}

/// Extracts and trims text blocks from a Bedrock Converse response.
fn extract_text(parsed: ConverseResponse) -> String {
    parsed
        .output
        .and_then(|o| o.message)
        .and_then(|m| m.content)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|b| b.text)
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_owned()
}

/// Shared bounded reqwest client with redirects disabled.
fn http_client() -> Result<&'static reqwest::Client, AppError> {
    static CLIENT: OnceLock<Option<reqwest::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(VOICE_TIMEOUT)
                .build()
                .ok()
        })
        .as_ref()
        .ok_or_else(|| AppError::ServiceUnavailable("HTTP client unavailable".to_owned()))
}

#[cfg(test)]
mod tests {
    use super::{bedrock_audio_format, converse_url};

    /// Confirms MIME mapping accepts wav/mp3 and rejects unsupported browser containers.
    #[test]
    fn maps_supported_audio_formats() {
        assert_eq!(bedrock_audio_format("audio/wav"), Some("wav"));
        assert_eq!(bedrock_audio_format("audio/x-wav; codecs=1"), Some("wav"));
        assert_eq!(bedrock_audio_format("audio/mpeg"), Some("mp3"));
        assert_eq!(bedrock_audio_format("audio/webm"), None);
    }

    /// Confirms Converse URL derives cleanly from the India-validated OpenAI base URL.
    #[test]
    fn builds_converse_url_from_india_base() {
        assert_eq!(
            converse_url(
                "https://bedrock-runtime.ap-south-1.amazonaws.com/openai/v1",
                "mistral.voxtral-small-24b-2507"
            ),
            "https://bedrock-runtime.ap-south-1.amazonaws.com/model/mistral.voxtral-small-24b-2507/converse"
        );
    }
}
