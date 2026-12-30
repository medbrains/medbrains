//! CSSD Sterile Tray End-to-End Patient Recall Traceability (`MB-283`).
//!
//! Traces any failed autoclave sterilization cycle (positive Biological Indicator or
//! failed Bowie-Dick test) forward to every tray issued from that load and every
//! patient surgery where those trays were opened.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// Linkage record between an autoclave load, a sterile tray barcode, and an optional OT case.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrayUsageRecord {
    pub autoclave_load_id: String,
    pub tray_barcode: String,
    pub patient_uhid: Option<String>,
    pub ot_case_id: Option<String>,
}

/// Recall impact report produced when an autoclave load fails BI/CI verification.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SterilizationRecallReport {
    pub failed_load_id: String,
    pub unused_trays_to_quarantine: Vec<String>,
    pub exposed_patient_uhids: Vec<String>,
    pub affected_ot_cases: Vec<String>,
}

/// Traces all exposed patients and unused trays linked to a failed sterilization load.
#[must_use]
pub fn trace_sterilization_recall(
    failed_load_id: &str,
    records: &[TrayUsageRecord],
) -> SterilizationRecallReport {
    let mut unused = Vec::new();
    let mut patients = HashSet::new();
    let mut cases = HashSet::new();
    let mut seen_tray: HashMap<&str, bool> = HashMap::new();

    for rec in records {
        if rec.autoclave_load_id != failed_load_id {
            continue;
        }
        if let Some(uhid) = &rec.patient_uhid {
            patients.insert(uhid.clone());
            if let Some(case_id) = &rec.ot_case_id {
                cases.insert(case_id.clone());
            }
            seen_tray.insert(&rec.tray_barcode, true);
        } else {
            seen_tray.entry(&rec.tray_barcode).or_insert(false);
        }
    }

    for (tray, was_used) in seen_tray {
        if !was_used {
            unused.push(tray.to_string());
        }
    }
    unused.sort();
    let mut exposed_patient_uhids: Vec<String> = patients.into_iter().collect();
    exposed_patient_uhids.sort();
    let mut affected_ot_cases: Vec<String> = cases.into_iter().collect();
    affected_ot_cases.sort();

    SterilizationRecallReport {
        failed_load_id: failed_load_id.to_string(),
        unused_trays_to_quarantine: unused,
        exposed_patient_uhids,
        affected_ot_cases,
    }
}

#[cfg(test)]
mod tests {
    use super::{TrayUsageRecord, trace_sterilization_recall};

    #[test]
    fn failed_bi_load_traces_both_exposed_patients_and_shelf_trays() {
        let records = vec![
            TrayUsageRecord {
                autoclave_load_id: "LOAD-88".to_string(),
                tray_barcode: "TRAY-01".to_string(),
                patient_uhid: Some("MB-00101".to_string()),
                ot_case_id: Some("OT-501".to_string()),
            },
            TrayUsageRecord {
                autoclave_load_id: "LOAD-88".to_string(),
                tray_barcode: "TRAY-02".to_string(),
                patient_uhid: None,
                ot_case_id: None,
            },
            TrayUsageRecord {
                autoclave_load_id: "LOAD-89".to_string(),
                tray_barcode: "TRAY-03".to_string(),
                patient_uhid: Some("MB-00999".to_string()),
                ot_case_id: Some("OT-502".to_string()),
            },
        ];
        let report = trace_sterilization_recall("LOAD-88", &records);
        assert_eq!(report.exposed_patient_uhids, vec!["MB-00101"]);
        assert_eq!(report.affected_ot_cases, vec!["OT-501"]);
        assert_eq!(report.unused_trays_to_quarantine, vec!["TRAY-02"]);
    }
}
