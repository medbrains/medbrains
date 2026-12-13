#![cfg(test)]
#![allow(clippy::cast_possible_wrap)]
//! Tests and multi-slice CT/MRI benchmark for `.mbz` PACS storage and zero-recompression RWE de-id.

use medbrains_mbz::{MbzError, extract_metadata, parse_header};
use serde_json::json;
use uuid::Uuid;

use super::{
    StudyArchiveSpec, benchmark_study_volume, decode_pacs_chunk, decode_pacs_study,
    deidentify_pacs_archive, encode_pacs_study,
};

/// Build a synthetic multi-slice CT thorax volume with `-3024` gantry border and anatomical gradients.
fn synthetic_ct_volume(w: usize, h: usize, z: usize) -> Vec<Vec<i16>> {
    let (cx, cy, r2) = ((w / 2) as i32, (h / 2) as i32, ((w / 2 - 8) as i32).pow(2));
    (0..z)
        .map(|sz| {
            let mut slice = vec![-3024i16; w * h];
            for y in 0..h {
                for x in 0..w {
                    let (dx, dy) = (x as i32 - cx, y as i32 - cy);
                    if dx * dx + dy * dy <= r2 {
                        let hu = 40 + (dx / 4) + (dy / 4) + (sz as i32 * 3);
                        slice[y * w + x] = hu as i16;
                    }
                }
            }
            slice
        })
        .collect()
}

/// Build a realistic DICOM PS3.18 JSON study payload carrying PHI tags to verify Annex E scrubbing.
fn sample_dicom_json() -> Result<Vec<u8>, serde_json::Error> {
    serde_json::to_vec(&json!([{
        "00100010": { "vr": "PN", "Value": [{ "Alphabetic": "Iyer^Ravi" }] },
        "00100020": { "vr": "LO", "Value": ["UH-0042"] },
        "00100030": { "vr": "DA", "Value": ["19800309"] },
        "00101005": { "vr": "PN", "Value": [{ "Alphabetic": "Alice^BirthName" }] },
        "00181000": { "vr": "LO", "Value": ["SERIAL-9988"] },
        "00100040": { "vr": "CS", "Value": ["M"] },
        "00101010": { "vr": "AS", "Value": ["046Y"] },
        "00080050": { "vr": "SH", "Value": ["RA00000095"] },
        "00080080": { "vr": "LO", "Value": ["City Hospital"] },
        "00081050": { "vr": "PN", "Value": [{ "Alphabetic": "Dr^Who" }] },
        "0020000D": { "vr": "UI", "Value": ["1.2.840.113619.2.55.3.283116"] }
    }]))
}

/// Build a deterministic `StudyArchiveSpec` for unit and benchmark tests.
fn test_spec(w: usize, h: usize, chunk_slices: u16) -> StudyArchiveSpec {
    StudyArchiveSpec {
        tenant_id: Uuid::from_u128(0x0190_0000_0000_7000_8000_0000_0000_0042),
        study_uid: "1.2.840.113619.2.55.3.283116".to_owned(),
        key: [0x5Au8; 32],
        width: w,
        height: h,
        chunk_slices,
        max_error: 0,
    }
}

/// Verify encrypted PACS study round-trip, O(1) chunk seek, and cross-tenant/cross-study isolation.
#[tokio::test]
async fn pacs_study_round_trip_o1_seek_and_tenant_isolation()
-> Result<(), Box<dyn std::error::Error>> {
    let spec = test_spec(64, 64, 4);
    let slices = synthetic_ct_volume(64, 64, 8);
    let expected: Vec<i16> = slices.iter().flatten().copied().collect();
    let meta = sample_dicom_json()?;

    let archive = encode_pacs_study(&spec, slices.clone(), meta).await?;
    let (hdr, decoded) = decode_pacs_study(
        archive.clone(),
        spec.tenant_id,
        &spec.study_uid,
        spec.key,
        64 * 64 * 8,
    )
    .await?;
    assert!(hdr.encrypted);
    assert_eq!(decoded, expected);

    // O(1) random-access seek to chunk 1 (slices 4..8).
    let chunk1 = decode_pacs_chunk(
        &archive,
        1,
        spec.tenant_id,
        &spec.study_uid,
        spec.key,
        64 * 64 * 4,
    )?;
    assert_eq!(
        chunk1,
        slices[4..8].iter().flatten().copied().collect::<Vec<_>>()
    );

    // Wrong tenant or wrong study UID fails AEAD verification.
    let other_tenant = Uuid::from_u128(99);
    assert!(matches!(
        decode_pacs_chunk(
            &archive,
            0,
            other_tenant,
            &spec.study_uid,
            spec.key,
            64 * 64 * 4
        ),
        Err(MbzError::AuthFailed(_))
    ));
    assert!(matches!(
        decode_pacs_chunk(
            &archive,
            0,
            spec.tenant_id,
            "1.2.840.other",
            spec.key,
            64 * 64 * 4
        ),
        Err(MbzError::AuthFailed(_))
    ));
    Ok(())
}

/// Verify zero-recompression RWE de-identification strips DICOM PS3.15 PHI without touching voxels.
#[tokio::test]
async fn deidentify_pacs_archive_strips_phi_with_zero_voxel_recompression()
-> Result<(), Box<dyn std::error::Error>> {
    let spec = test_spec(48, 48, 4);
    let slices = synthetic_ct_volume(48, 48, 8);
    let expected: Vec<i16> = slices.iter().flatten().copied().collect();
    let archive = encode_pacs_study(&spec, slices, sample_dicom_json()?).await?;
    let orig_hdr = parse_header(&archive)?;

    let rwe = deidentify_pacs_archive(&archive, "RWE-COHORT-7")?;
    let rwe_hdr = parse_header(&rwe)?;

    // Voxel prefix & Merkle root are byte-for-byte identical (zero voxel recompression).
    assert_eq!(rwe_hdr.merkle_root, orig_hdr.merkle_root);
    let pre = usize::try_from(orig_hdr.meta_offset)?;
    assert_eq!(&rwe[..pre], &archive[..pre]);

    // Scrubbed metadata carries zero PHI and preserves clinical sex, age, and study UID.
    let clean_text = String::from_utf8(extract_metadata(&rwe)?.to_vec())?;
    for phi in [
        "Iyer",
        "UH-0042",
        "19800309",
        "Alice^BirthName",
        "SERIAL-9988",
        "RA00000095",
        "City Hospital",
        "Dr^Who",
    ] {
        assert!(!clean_text.contains(phi), "PHI leaked: {phi}");
    }
    for kept in [
        "ANONYMOUS",
        "RWE-COHORT-7",
        "\"M\"",
        "046Y",
        "1.2.840.113619.2.55.3.283116",
    ] {
        assert!(clean_text.contains(kept), "clinical field missing: {kept}");
    }

    // Encrypted voxels still authenticate and decode bit-exactly.
    let (_, decoded) =
        decode_pacs_study(rwe, spec.tenant_id, &spec.study_uid, spec.key, 48 * 48 * 8).await?;
    assert_eq!(decoded, expected);

    // Non-DICOM JSON, private odd-group tags, and depth-9 nested SQ fail closed on encode & de-id.
    assert_eq!(
        encode_pacs_study(&spec, synthetic_ct_volume(48, 48, 2), b"not-json".to_vec()).await,
        Err(MbzError::CorruptStream("metadata must be valid dicom json"))
    );
    let raw_non_dicom = br#"{"patient_name":"Alice","patient_id":"MRN-42"}"#;
    assert_eq!(
        encode_pacs_study(
            &spec,
            synthetic_ct_volume(48, 48, 2),
            raw_non_dicom.to_vec()
        )
        .await,
        Err(MbzError::CorruptStream(
            "non-standard or private dicom tag refused"
        ))
    );
    let non_dicom_arc = medbrains_mbz::replace_metadata(&archive, raw_non_dicom)?;
    assert_eq!(
        deidentify_pacs_archive(&non_dicom_arc, "RWE-BAD"),
        Err(MbzError::CorruptStream(
            "non-standard or private dicom tag refused"
        ))
    );
    let private_tag = br#"{"00091001":{"vr":"LO","Value":["SECRET-PHI"]}}"#;
    let private_arc = medbrains_mbz::replace_metadata(&archive, private_tag)?;
    assert_eq!(
        deidentify_pacs_archive(&private_arc, "RWE-BAD"),
        Err(MbzError::CorruptStream(
            "non-standard or private dicom tag refused"
        ))
    );
    let mut deep =
        json!({ "00100010": { "vr": "PN", "Value": [{ "Alphabetic": "Hidden^Leaf" }] } });
    for _ in 0..9 {
        deep = json!({ "00081250": { "vr": "SQ", "Value": [deep] } });
    }
    let deep_arc = medbrains_mbz::replace_metadata(&archive, &serde_json::to_vec(&deep)?)?;
    assert_eq!(
        deidentify_pacs_archive(&deep_arc, "RWE-DEEP"),
        Err(MbzError::CorruptStream(
            "dicom sq depth exceeds scrubber limit"
        ))
    );
    let empty_arr = medbrains_mbz::replace_metadata(&archive, b"[]")?;
    assert_eq!(
        deidentify_pacs_archive(&empty_arr, "RWE-EMPTY"),
        Err(MbzError::CorruptStream("non-dicom metadata refused"))
    );
    let bad_vr = medbrains_mbz::replace_metadata(&archive, br#"{"00100010":{"vr":"bad"}}"#)?;
    assert_eq!(
        deidentify_pacs_archive(&bad_vr, "RWE-VR"),
        Err(MbzError::CorruptStream("invalid dicom element vr"))
    );
    let empty_obj = medbrains_mbz::replace_metadata(&archive, b"{}")?;
    assert_eq!(
        deidentify_pacs_archive(&empty_obj, "RWE-OBJ"),
        Err(MbzError::CorruptStream("empty dicom dataset refused"))
    );
    // Valid DICOM PS3.18 F.2.2 empty nested sequence item `{}` is accepted on encode & de-id,
    // while non-allowlisted identifying tags such as `00101005` (PatientBirthName) are stripped.
    let empty_sq_json = br#"{"00081250":{"vr":"SQ","Value":[{}]},"00101005":{"vr":"PN","Value":[{"Alphabetic":"Alice^Smith"}]},"00100040":{"vr":"CS","Value":["F"]}}"#;
    let empty_sq_arc = encode_pacs_study(
        &spec,
        synthetic_ct_volume(48, 48, 2),
        empty_sq_json.to_vec(),
    )
    .await?;
    let empty_sq_rwe = deidentify_pacs_archive(&empty_sq_arc, "RWE-SQ")?;
    let empty_sq_text = String::from_utf8(extract_metadata(&empty_sq_rwe)?.to_vec())?;
    assert!(!empty_sq_text.contains("Alice"));
    assert!(!empty_sq_text.contains("00101005"));
    assert!(!empty_sq_text.contains("00081250"));
    assert!(empty_sq_text.contains("\"F\""));
    Ok(())
}

/// Verify RWE allowlist strips Person Name VRs on any tag other than replaced PatientName and
/// preserves DICOM PS3.15 Retain Patient Characteristics & imaging geometry across study arrays.
#[tokio::test]
async fn deidentify_pacs_archive_enforces_rwe_allowlist_and_drops_pn_vr()
-> Result<(), Box<dyn std::error::Error>> {
    let spec = test_spec(48, 48, 2);
    let slices = synthetic_ct_volume(48, 48, 2);
    let payload = serde_json::to_vec(&json!([
        {
            "00100010": { "vr": "PN", "Value": [{ "Alphabetic": "Pat^Real" }] },
            "00100020": { "vr": "LO", "Value": ["MRN-991"] },
            "00100040": { "vr": "PN", "Value": [{ "Alphabetic": "Smuggled^Name" }] },
            "00101005": { "vr": "PN", "Value": [{ "Alphabetic": "Birth^Name" }] },
            "00080060": { "vr": "CS", "Value": ["CT"] },
            "00180050": { "vr": "DS", "Value": ["1.25"] },
            "00280010": { "vr": "US", "Value": [512] },
            "00081250": { "vr": "SQ", "Value": [{}] }
        }
    ]))?;
    let archive = encode_pacs_study(&spec, slices, payload).await?;
    let rwe = deidentify_pacs_archive(&archive, "RWE-ALLOW-1")?;
    let text = String::from_utf8(extract_metadata(&rwe)?.to_vec())?;
    for leaked in [
        "Pat^Real",
        "MRN-991",
        "Smuggled^Name",
        "Birth^Name",
        "00081250",
    ] {
        assert!(!text.contains(leaked), "leaked {leaked}: {text}");
    }
    for kept in ["ANONYMOUS", "RWE-ALLOW-1", "\"CT\"", "1.25", "512"] {
        assert!(text.contains(kept), "missing {kept}: {text}");
    }
    Ok(())
}

/// Verify multi-slice 256x256x16 lossless CT compression achieves >2x ratio with AEAD encryption.
#[test]
fn benchmark_multi_slice_ct_achieves_strong_lossless_compression_with_aead()
-> Result<(), Box<dyn std::error::Error>> {
    let spec = test_spec(256, 256, 4);
    let slices = synthetic_ct_volume(256, 256, 16);
    let refs: Vec<&[i16]> = slices.iter().map(Vec::as_slice).collect();
    let meta = sample_dicom_json()?;

    let metrics = benchmark_study_volume(&spec, &refs, &meta)?;
    assert_eq!(metrics.raw_bytes, 256 * 256 * 16 * 2);
    assert!(
        metrics.ratio > 2.0,
        "expected >2x lossless CT compression, got {:.2}x ({} -> {} B)",
        metrics.ratio,
        metrics.raw_bytes,
        metrics.mbz_bytes
    );
    Ok(())
}
