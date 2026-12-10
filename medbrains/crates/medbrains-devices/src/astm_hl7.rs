//! Bidirectional ASTM E1381/E1394 Host-Query (`Q`) & HL7 v2 MLLP framing (`MB-269`).
//!
//! Enables RS-232/TCP lab analyzers (Sysmex, Mindray, Roche Cobas, Erba) to query
//! ordered tests by specimen barcode (`Q|1|^BARCODE`) and exchange framed HL7 v2
//! `ORM^O01` / `ORU^R01` / `ACK` packets over MLLP (`<VT>...<FS><CR>`).

use serde::{Deserialize, Serialize};

/// MLLP start-of-block byte (`0x0B` / `<VT>`).
pub const MLLP_START: u8 = 0x0B;
/// MLLP end-of-block marker (`0x1C 0x0D` / `<FS><CR>`).
pub const MLLP_END: [u8; 2] = [0x1C, 0x0D];

/// Parsed ASTM E1394 Host-Query (`Q`) request from an analyzer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AstmHostQuery {
    pub sequence: String,
    pub specimen_barcodes: Vec<String>,
    pub starting_range: String,
}

/// One ordered test sent back to an analyzer in response to a Host-Query.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AnalyzerTestOrder {
    pub specimen_barcode: String,
    pub patient_uhid: String,
    pub patient_name: String,
    pub test_codes: Vec<String>,
    pub is_stat: bool,
}

/// Computes the 2-hex-digit ASTM E1381 modulo-256 frame checksum.
#[must_use]
pub fn astm_checksum(frame_body: &[u8]) -> String {
    let sum: u32 = frame_body.iter().map(|b| u32::from(*b)).sum();
    format!("{:02X}", sum & 0xFF)
}

/// Parses an ASTM E1394 `Q|` Host-Query record and extracts specimen barcodes.
#[must_use]
pub fn parse_astm_host_query(record: &str) -> Option<AstmHostQuery> {
    let fields: Vec<&str> = record.trim().split('|').collect();
    if fields.first().copied() != Some("Q") || fields.len() < 3 {
        return None;
    }
    let range = fields[2].trim();
    let barcodes = range
        .split('\\')
        .filter_map(|part| {
            let trimmed = part.trim_start_matches('^').trim();
            (!trimmed.is_empty()).then(|| trimmed.to_string())
        })
        .collect();
    Some(AstmHostQuery {
        sequence: fields[1].trim().to_string(),
        specimen_barcodes: barcodes,
        starting_range: range.to_string(),
    })
}

/// Builds a complete ASTM E1394 Host-Query reply (`H`, `P`, `O`, `L` records).
#[must_use]
pub fn build_astm_order_reply(order: &AnalyzerTestOrder) -> Vec<String> {
    let tests = order
        .test_codes
        .iter()
        .map(|code| format!("^^^{code}"))
        .collect::<Vec<_>>()
        .join("\\");
    let priority = if order.is_stat { "S" } else { "R" };
    vec![
        "H|\\^&|||MedBrains-LIS|||||||P|E1394-97".to_string(),
        format!("P|1|{}|||{}", order.patient_uhid, order.patient_name),
        format!("O|1|{}||{tests}|{priority}", order.specimen_barcode),
        "L|1|N".to_string(),
    ]
}

/// Wraps an HL7 v2 message payload in MLLP framing bytes (`<VT>payload<FS><CR>`).
#[must_use]
pub fn frame_hl7_mllp(hl7_payload: &str) -> Vec<u8> {
    let mut framed = Vec::with_capacity(hl7_payload.len() + 3);
    framed.push(MLLP_START);
    framed.extend_from_slice(hl7_payload.as_bytes());
    framed.extend_from_slice(&MLLP_END);
    framed
}

/// Unwraps an MLLP-framed HL7 v2 message and validates start/end markers.
#[must_use]
pub fn unframe_hl7_mllp(raw: &[u8]) -> Option<String> {
    if raw.len() < 4 || raw[0] != MLLP_START || raw[raw.len() - 2..] != MLLP_END {
        return None;
    }
    String::from_utf8(raw[1..raw.len() - 2].to_vec()).ok()
}

/// Builds an HL7 v2 `ACK` message referencing the inbound `MSH-10` control ID.
#[must_use]
pub fn build_hl7_ack(control_id: &str, accept_code: &str, text: &str) -> String {
    format!(
        "MSH|^~\\&|MEDBRAINS|LIS|ANALYZER|LAB||ACK|{control_id}-ACK|P|2.5.1\rMSA|{accept_code}|{control_id}|{text}\r"
    )
}

#[cfg(test)]
mod tests {
    use super::{
        AnalyzerTestOrder, astm_checksum, build_astm_order_reply, build_hl7_ack, frame_hl7_mllp,
        parse_astm_host_query, unframe_hl7_mllp,
    };

    #[test]
    fn astm_host_query_parses_multiple_specimen_barcodes_and_builds_order() {
        let q = parse_astm_host_query("Q|1|^BC1001\\^BC1002||ALL");
        assert!(q.is_some());
        if let Some(parsed) = q {
            assert_eq!(parsed.specimen_barcodes, vec!["BC1001", "BC1002"]);
        }
        let reply = build_astm_order_reply(&AnalyzerTestOrder {
            specimen_barcode: "BC1001".to_string(),
            patient_uhid: "MB-00068".to_string(),
            patient_name: "Sharma^Asha".to_string(),
            test_codes: vec!["CBC".to_string(), "HBA1C".to_string()],
            is_stat: true,
        });
        assert_eq!(reply.len(), 4);
        assert!(reply[2].contains("^^^CBC\\^^^HBA1C|S"));
        assert_eq!(
            astm_checksum(b"1H|\\^&|||"),
            format!(
                "{:02X}",
                b"1H|\\^&|||".iter().map(|b| u32::from(*b)).sum::<u32>() & 0xFF
            )
        );
    }

    #[test]
    fn hl7_mllp_roundtrips_and_generates_ack() {
        let msg = "MSH|^~\\&|SYS|LAB|MB|LIS|20261210||ORU^R01|MSG42|P|2.5.1\r";
        let framed = frame_hl7_mllp(msg);
        assert_eq!(unframe_hl7_mllp(&framed).as_deref(), Some(msg));
        assert!(unframe_hl7_mllp(b"bad-frame").is_none());
        let ack = build_hl7_ack("MSG42", "AA", "Accepted");
        assert!(ack.contains("MSA|AA|MSG42|Accepted"));
    }
}
