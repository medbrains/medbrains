//! AWS Transcribe Streaming SigV4 presigning and EventStream binary framing.

use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use hmac::{Hmac, KeyInit as _, Mac as _};
use sha2::{Digest as _, Sha256};

type HmacSha256 = Hmac<Sha256>;

/// Extracts raw 16-bit PCM bytes from a RIFF/WAV buffer by locating the `data` subchunk.
#[must_use]
pub(super) fn extract_wav_pcm(audio: &[u8]) -> &[u8] {
    if audio.len() < 44 || &audio[0..4] != b"RIFF" || &audio[8..12] != b"WAVE" {
        return audio;
    }
    let mut pos = 12usize;
    while pos + 8 <= audio.len() {
        let id = &audio[pos..pos + 4];
        let size = u32::from_le_bytes([
            audio[pos + 4],
            audio[pos + 5],
            audio[pos + 6],
            audio[pos + 7],
        ]) as usize;
        let data_start = pos + 8;
        if id == b"data" {
            let end = data_start.saturating_add(size).min(audio.len());
            return &audio[data_start..end];
        }
        pos = data_start.saturating_add(size).saturating_add(size % 2);
    }
    &audio[44..]
}

/// Encodes one AWS EventStream `AudioEvent` binary frame with prelude + message CRC32.
#[must_use]
pub(super) fn encode_audio_event(pcm: &[u8]) -> Vec<u8> {
    let headers = [
        (":content-type", "application/octet-stream"),
        (":event-type", "AudioEvent"),
        (":message-type", "event"),
    ];
    let mut hdr = Vec::with_capacity(96);
    for (name, val) in headers {
        let nb = name.as_bytes();
        let vb = val.as_bytes();
        hdr.push(u8::try_from(nb.len()).unwrap_or(0));
        hdr.extend_from_slice(nb);
        hdr.push(7);
        hdr.extend_from_slice(&u16::try_from(vb.len()).unwrap_or(0).to_be_bytes());
        hdr.extend_from_slice(vb);
    }
    let total = 12 + hdr.len() + pcm.len() + 4;
    let mut frame = Vec::with_capacity(total);
    frame.extend_from_slice(&u32::try_from(total).unwrap_or(0).to_be_bytes());
    frame.extend_from_slice(&u32::try_from(hdr.len()).unwrap_or(0).to_be_bytes());
    frame.extend_from_slice(&crc32fast::hash(&frame[0..8]).to_be_bytes());
    frame.extend_from_slice(&hdr);
    frame.extend_from_slice(pcm);
    frame.extend_from_slice(&crc32fast::hash(&frame).to_be_bytes());
    frame
}

/// Extracts the `:message-type` header and payload slice from an AWS EventStream frame.
#[must_use]
pub(super) fn decode_event_payload(frame: &[u8]) -> Option<(String, &[u8])> {
    if frame.len() < 16 {
        return None;
    }
    let total = u32::from_be_bytes([frame[0], frame[1], frame[2], frame[3]]) as usize;
    let hdr_len = u32::from_be_bytes([frame[4], frame[5], frame[6], frame[7]]) as usize;
    if total > frame.len() || 12 + hdr_len + 4 > total {
        return None;
    }
    let (mut pos, hdr_end, mut msg_type) = (12, 12 + hdr_len, String::new());
    while pos < hdr_end {
        let nlen = usize::from(*frame.get(pos)?);
        pos += 1;
        let name = std::str::from_utf8(frame.get(pos..pos + nlen)?).ok()?;
        pos += nlen;
        let vtype = *frame.get(pos)?;
        pos += 1;
        if vtype != 7 {
            break;
        }
        let vlen = usize::from(u16::from_be_bytes([*frame.get(pos)?, *frame.get(pos + 1)?]));
        pos += 2;
        let val = std::str::from_utf8(frame.get(pos..pos + vlen)?).ok()?;
        pos += vlen;
        if name == ":message-type" {
            msg_type = val.to_owned();
        }
    }
    Some((msg_type, &frame[hdr_end..total - 4]))
}

/// Percent-encodes a query key or value strictly per AWS SigV4 rules.
fn sigv4_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 8);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(char::from(b));
        } else {
            use std::fmt::Write as _;
            let _ = write!(out, "%{b:02X}");
        }
    }
    out
}

/// Computes HMAC-SHA256(key, msg).
fn hmac_sha256(key: &[u8], msg: &[u8]) -> Vec<u8> {
    let Ok(mut mac) = HmacSha256::new_from_slice(key) else {
        return Vec::new();
    };
    mac.update(msg);
    mac.finalize().into_bytes().to_vec()
}

/// Hex-encodes a byte slice in lowercase.
fn hex_lower(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        let _ = write!(out, "{b:02x}");
    }
    out
}

/// Builds a SigV4-presigned `wss://` URL for AWS Transcribe Streaming.
#[must_use]
pub(super) fn presign_transcribe_url(
    region: &str,
    access_key: &str,
    secret_key: &str,
    session_token: Option<&str>,
    langs: &[&str],
    now: DateTime<Utc>,
) -> String {
    let host = format!("transcribestreaming.{region}.amazonaws.com:8443");
    let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
    let date_stamp = now.format("%Y%m%d").to_string();
    let scope = format!("{date_stamp}/{region}/transcribe/aws4_request");
    let mut q = base_query(langs, access_key, &scope, &amz_date, session_token);
    let cqs = q
        .iter()
        .map(|(k, v)| format!("{}={}", sigv4_encode(k), sigv4_encode(v)))
        .collect::<Vec<_>>()
        .join("&");
    let empty_hash = hex_lower(&Sha256::digest(b""));
    let creq =
        format!("GET\n/stream-transcription-websocket\n{cqs}\nhost:{host}\n\nhost\n{empty_hash}");
    let sts = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        hex_lower(&Sha256::digest(creq.as_bytes()))
    );
    let k_date = hmac_sha256(
        format!("AWS4{secret_key}").as_bytes(),
        date_stamp.as_bytes(),
    );
    let k_signing = hmac_sha256(
        &hmac_sha256(&hmac_sha256(&k_date, region.as_bytes()), b"transcribe"),
        b"aws4_request",
    );
    let sig = hex_lower(&hmac_sha256(&k_signing, sts.as_bytes()));
    q.clear();
    format!("wss://{host}/stream-transcription-websocket?{cqs}&X-Amz-Signature={sig}")
}

/// Builds the sorted query parameter map for AWS Transcribe Streaming SigV4 signing.
fn base_query(
    langs: &[&str],
    access_key: &str,
    scope: &str,
    amz_date: &str,
    session_token: Option<&str>,
) -> BTreeMap<String, String> {
    let mut q: BTreeMap<String, String> = BTreeMap::new();
    q.insert("media-encoding".to_owned(), "pcm".to_owned());
    q.insert("sample-rate".to_owned(), "16000".to_owned());
    q.insert("show-speaker-label".to_owned(), "true".to_owned());
    if langs.len() == 1 {
        q.insert("language-code".to_owned(), langs[0].to_owned());
    } else {
        q.insert("identify-multiple-languages".to_owned(), "true".to_owned());
        q.insert("language-options".to_owned(), langs.join(","));
    }
    q.insert("X-Amz-Algorithm".to_owned(), "AWS4-HMAC-SHA256".to_owned());
    q.insert(
        "X-Amz-Credential".to_owned(),
        format!("{access_key}/{scope}"),
    );
    q.insert("X-Amz-Date".to_owned(), amz_date.to_owned());
    q.insert("X-Amz-Expires".to_owned(), "300".to_owned());
    q.insert("X-Amz-SignedHeaders".to_owned(), "host".to_owned());
    if let Some(tok) = session_token {
        q.insert("X-Amz-Security-Token".to_owned(), tok.to_owned());
    }
    q
}
