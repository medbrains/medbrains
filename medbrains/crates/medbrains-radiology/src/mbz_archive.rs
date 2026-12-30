//! `.mbz` v1 PACS imaging archive integration and zero-recompression RWE de-identification.
//!
//! Combines `medbrains-mbz` per-chunk `AES-256-GCM` AEAD + volume-bound Merkle integrity with
//! DICOM PS3.15 Annex E metadata scrubbing (`crate::deidentify::scrub_json`) so hospitals can
//! store compressed multi-slice CT/MRI volumes with O(1) slice-group seek and strip all patient
//! identity from detached DICOM JSON trailers without decrypting or recompressing voxel chunks.

#[cfg(test)]
#[path = "mbz_archive_tests.rs"]
mod tests;

use std::time::Instant;

use medbrains_mbz::{
    MbzError, MbzHeader, MbzSecurity, decode_chunk_at_i16, decode_volume_async, decode_volume_i16,
    encode_volume_async, encode_volume_i16, extract_metadata, replace_metadata,
};
use uuid::Uuid;

use crate::deidentify;

/// MIME type for `MedBrains` `.mbz` v1 encrypted medical imaging archives.
pub const MBZ_CONTENT_TYPE: &str = "application/vnd.medbrains.mbz+v1";

/// Parameters identifying a tenant- and study-scoped `.mbz` archive.
#[derive(Debug, Clone)]
pub struct StudyArchiveSpec {
    pub tenant_id: Uuid,
    pub study_uid: String,
    pub key: [u8; 32],
    pub width: usize,
    pub height: usize,
    pub chunk_slices: u16,
    pub max_error: u8,
}

/// Measured compression ratio and wall-clock latency for a multi-slice volume benchmark.
#[derive(Debug, Clone, Copy)]
pub struct CompressionMetrics {
    pub raw_bytes: usize,
    pub mbz_bytes: usize,
    pub ratio: f64,
    pub encode_ms: f64,
    pub decode_ms: f64,
}

/// Construct tenant- and study-bound AEAD security context for `medbrains-mbz`.
fn security_for(tenant_id: Uuid, study_uid: &str, key: [u8; 32]) -> MbzSecurity {
    MbzSecurity {
        key,
        tenant_id: tenant_id.to_string(),
        study_id: study_uid.to_owned(),
    }
}

/// Maximum nested DICOM `SQ` depth matching `crate::deidentify::MAX_DEPTH` (fail closed beyond it).
const MAX_DICOM_SQ_DEPTH: usize = 8;

/// Strict RWE export allowlist: replaced identity (`00100010`/`00100020`), DICOM PS3.15
/// Retain Patient Characteristics, Retain UIDs, and non-identifying imaging/geometry tags.
const RWE_ALLOWED_TAGS: &[&str] = &[
    "00080005", "00080008", "00080016", "00080018", "00080060", "00080061", "00100010", "00100020",
    "00100040", "00101010", "00101020", "00101030", "00180015", "00180050", "00180060", "00185100",
    "0020000D", "0020000E", "00200011", "00200013", "00200032", "00200037", "00280002", "00280004",
    "00280010", "00280011", "00280030", "00280100", "00280101", "00280102", "00280103", "00281050",
    "00281051", "00281052", "00281053",
];

/// Retain only explicitly allowed clinical/imaging tags on a scrubbed DICOM JSON payload.
fn retain_rwe_allowed_tags(scrubbed: &[u8]) -> Result<Vec<u8>, MbzError> {
    let mut val: serde_json::Value = serde_json::from_slice(scrubbed)
        .map_err(|_| MbzError::CorruptStream("non-dicom metadata refused"))?;
    let keep = |map: &mut serde_json::Map<String, serde_json::Value>| {
        map.retain(|tag, elem| {
            RWE_ALLOWED_TAGS.contains(&tag.as_str())
                && (tag == "00100010"
                    || elem.get("vr").and_then(serde_json::Value::as_str) != Some("PN"))
        });
    };
    match &mut val {
        serde_json::Value::Object(map) => keep(map),
        serde_json::Value::Array(arr) => {
            for item in arr.iter_mut() {
                let map = item
                    .as_object_mut()
                    .ok_or(MbzError::CorruptStream("non-dicom dataset refused"))?;
                keep(map);
            }
        }
        _ => return Err(MbzError::CorruptStream("non-dicom metadata refused")),
    }
    serde_json::to_vec(&val).map_err(|_| MbzError::CorruptStream("non-dicom metadata refused"))
}

/// Validate that a JSON object conforms to DICOM PS3.18 F.2 (`GGGGEEEE` standard even-group tags
/// with 2-letter uppercase `vr`) and does not exceed `MAX_DICOM_SQ_DEPTH` nested `SQ` levels.
/// Top-level datasets (`depth == 0`) must be non-empty; nested `SQ` items may be `{}` per PS3.18 F.2.2.
fn validate_dicom_dataset(
    obj: &serde_json::Map<String, serde_json::Value>,
    depth: usize,
) -> Result<(), MbzError> {
    if depth == 0 && obj.is_empty() {
        return Err(MbzError::CorruptStream("empty dicom dataset refused"));
    }
    for (tag, elem) in obj {
        let ok_tag = tag.len() == 8
            && tag
                .bytes()
                .all(|b| b.is_ascii_digit() || matches!(b, b'A'..=b'F'));
        let group = ok_tag
            .then(|| u16::from_str_radix(&tag[..4], 16).ok())
            .flatten();
        if group.is_none_or(|g| g % 2 != 0) {
            return Err(MbzError::CorruptStream(
                "non-standard or private dicom tag refused",
            ));
        }
        let vr = elem
            .as_object()
            .and_then(|m| m.get("vr"))
            .and_then(serde_json::Value::as_str)
            .filter(|v| v.len() == 2 && v.bytes().all(|b| b.is_ascii_uppercase()))
            .ok_or(MbzError::CorruptStream("invalid dicom element vr"))?;
        if vr == "SQ"
            && let Some(val) = elem.get("Value")
        {
            let items = val
                .as_array()
                .ok_or(MbzError::CorruptStream("invalid dicom sq value"))?;
            if !items.is_empty() && depth >= MAX_DICOM_SQ_DEPTH {
                return Err(MbzError::CorruptStream(
                    "dicom sq depth exceeds scrubber limit",
                ));
            }
            for item in items {
                let sub = item
                    .as_object()
                    .ok_or(MbzError::CorruptStream("non-object dicom sq item"))?;
                validate_dicom_dataset(sub, depth + 1)?;
            }
        }
    }
    Ok(())
}

/// Validate a DICOM PS3.18 JSON payload (single dataset object or non-empty array of datasets).
fn validate_dicom_json(bytes: &[u8]) -> Result<(), MbzError> {
    let value: serde_json::Value = serde_json::from_slice(bytes)
        .map_err(|_| MbzError::CorruptStream("metadata must be valid dicom json"))?;
    match &value {
        serde_json::Value::Object(map) => validate_dicom_dataset(map, 0),
        serde_json::Value::Array(arr) if !arr.is_empty() => arr.iter().try_for_each(|item| {
            let map = item
                .as_object()
                .ok_or(MbzError::CorruptStream("non-dicom dataset refused"))?;
            validate_dicom_dataset(map, 0)
        }),
        _ => Err(MbzError::CorruptStream("non-dicom metadata refused")),
    }
}

/// Encode a multi-slice CT/MRI `i16` volume and DICOM PS3.18 JSON metadata into an encrypted `.mbz` archive.
///
/// # Errors
/// Fails closed if `dicom_json` is not valid DICOM PS3.18 JSON or violates `.mbz` limits.
pub async fn encode_pacs_study(
    spec: &StudyArchiveSpec,
    slices: Vec<Vec<i16>>,
    dicom_json: Vec<u8>,
) -> Result<Vec<u8>, MbzError> {
    validate_dicom_json(&dicom_json)?;
    let security = security_for(spec.tenant_id, &spec.study_uid, spec.key);
    encode_volume_async(
        slices,
        spec.width,
        spec.height,
        spec.chunk_slices,
        spec.max_error,
        dicom_json,
        Some(security),
    )
    .await
}

/// Decode and authenticate an encrypted `.mbz` PACS study on Tokio's blocking pool.
///
/// # Errors
/// Returns `MbzError::AuthFailed` on wrong key, tenant/study AAD mismatch, truncation, or Merkle mismatch.
pub async fn decode_pacs_study(
    archive: Vec<u8>,
    tenant_id: Uuid,
    study_uid: &str,
    key: [u8; 32],
    max_voxels: usize,
) -> Result<(MbzHeader, Vec<i16>), MbzError> {
    let sec = security_for(tenant_id, study_uid, key);
    decode_volume_async(archive, Some(sec), max_voxels).await
}

/// Decode a single slice group (`chunk_idx`) in O(1) without decompressing the rest of the study.
///
/// # Errors
/// Fails on invalid chunk index, key/AAD mismatch, or voxel budget violation.
pub fn decode_pacs_chunk(
    archive: &[u8],
    chunk_idx: u32,
    tenant_id: Uuid,
    study_uid: &str,
    key: [u8; 32],
    max_chunk_voxels: usize,
) -> Result<Vec<i16>, MbzError> {
    let sec = security_for(tenant_id, study_uid, key);
    decode_chunk_at_i16(archive, chunk_idx, Some(&sec), max_chunk_voxels)
}

/// De-identify a `.mbz` PACS archive for RWE export in O(1) without decrypting or recompressing voxels.
///
/// Extracts the detached DICOM PS3.18 JSON trailer, applies DICOM PS3.15 Annex E PHI scrubbing
/// (`crate::deidentify::scrub_json`, failing closed on non-DICOM payloads), and swaps the trailer
/// after verifying strict chunk contiguity and zero reserved index bytes.
///
/// # Errors
/// Fails closed if the archive is corrupt, contains slack/reserved bytes, or has non-DICOM JSON metadata.
pub fn deidentify_pacs_archive(archive: &[u8], pseudonym: &str) -> Result<Vec<u8>, MbzError> {
    let raw_meta = extract_metadata(archive)?;
    validate_dicom_json(raw_meta)?;
    let scrubbed = deidentify::scrub_json(raw_meta, pseudonym)
        .ok_or(MbzError::CorruptStream("non-dicom metadata refused"))?;
    let clean_meta = retain_rwe_allowed_tags(&scrubbed)?;
    replace_metadata(archive, &clean_meta)
}

/// Benchmark synchronous `.mbz` encode + AEAD + full decode on a multi-slice `i16` study volume.
///
/// # Errors
/// Propagates any `.mbz` encoding or authentication error.
#[allow(clippy::cast_precision_loss)]
pub fn benchmark_study_volume(
    spec: &StudyArchiveSpec,
    slices: &[&[i16]],
    dicom_json: &[u8],
) -> Result<CompressionMetrics, MbzError> {
    let security = security_for(spec.tenant_id, &spec.study_uid, spec.key);
    let raw_bytes = slices.iter().map(|s| s.len() * 2).sum::<usize>();
    let t0 = Instant::now();
    let archive = encode_volume_i16(
        slices,
        spec.width,
        spec.height,
        spec.chunk_slices,
        spec.max_error,
        dicom_json,
        Some(&security),
    )?;
    let encode_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let t1 = Instant::now();
    let max_voxels = spec
        .width
        .saturating_mul(spec.height)
        .saturating_mul(slices.len());
    let _ = decode_volume_i16(&archive, Some(&security), max_voxels)?;
    let decode_ms = t1.elapsed().as_secs_f64() * 1000.0;
    let mbz_bytes = archive.len();
    let ratio = if mbz_bytes > 0 {
        raw_bytes as f64 / mbz_bytes as f64
    } else {
        0.0
    };
    Ok(CompressionMetrics {
        raw_bytes,
        mbz_bytes,
        ratio,
        encode_ms,
        decode_ms,
    })
}
