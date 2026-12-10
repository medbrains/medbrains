//! Enterprise Hospital Chain Pack: Group EMPI Matcher & Hub-and-Spoke Routing (`MB-287`).
//!
//! Scores cross-branch patient identity candidates deterministically (ABHA number,
//! normalized mobile, date of birth, and normalized name) so multi-hospital chains
//! link one longitudinal chart without merging false positives.

use serde::{Deserialize, Serialize};

/// Patient demographic snapshot from one hospital branch in a group chain.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BranchPatientRecord {
    pub branch_code: String,
    pub local_uhid: String,
    pub abha_number: Option<String>,
    pub mobile_digits: String,
    pub dob_iso: String,
    pub full_name: String,
}

/// Match confidence tier returned by the Group EMPI scoring engine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EmpiMatchTier {
    AutoLink,
    HumanReviewQueue,
    NoMatch,
}

/// EMPI cross-branch comparison output.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EmpiMatchResult {
    pub score: u8,
    pub tier: EmpiMatchTier,
    pub matched_signals: Vec<String>,
}

/// Normalises a string to lowercase alphanumeric tokens for cross-branch comparison.
fn norm(s: &str) -> String {
    s.chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

/// Scores identity similarity between two branch patient records (`0..=100`).
#[must_use]
pub fn score_group_empi_match(a: &BranchPatientRecord, b: &BranchPatientRecord) -> EmpiMatchResult {
    let mut score: u8 = 0;
    let mut signals = Vec::new();

    if let (Some(ab1), Some(ab2)) = (&a.abha_number, &b.abha_number) {
        let n1 = norm(ab1);
        if !n1.is_empty() && n1 == norm(ab2) {
            score = score.saturating_add(70);
            signals.push("exact_abha".to_string());
        }
    }
    if !a.mobile_digits.is_empty() && norm(&a.mobile_digits) == norm(&b.mobile_digits) {
        score = score.saturating_add(35);
        signals.push("exact_mobile".to_string());
    }
    if !a.dob_iso.is_empty() && a.dob_iso.trim() == b.dob_iso.trim() {
        score = score.saturating_add(35);
        signals.push("exact_dob".to_string());
    }
    if !a.full_name.is_empty() && norm(&a.full_name) == norm(&b.full_name) {
        score = score.saturating_add(30);
        signals.push("exact_name".to_string());
    }

    let capped = score.min(100);
    let tier = if capped >= 90 {
        EmpiMatchTier::AutoLink
    } else if capped >= 65 {
        EmpiMatchTier::HumanReviewQueue
    } else {
        EmpiMatchTier::NoMatch
    };

    EmpiMatchResult {
        score: capped,
        tier,
        matched_signals: signals,
    }
}

/// Hub-and-spoke diagnostic routing decision for multi-branch chains (`MB-287`).
#[must_use]
pub fn route_hub_and_spoke_order<'a>(
    spoke_branch: &'a str,
    hub_branch: &'a str,
    is_specialized_test: bool,
) -> &'a str {
    if is_specialized_test {
        hub_branch
    } else {
        spoke_branch
    }
}

#[cfg(test)]
mod tests {
    use super::{
        BranchPatientRecord, EmpiMatchTier, route_hub_and_spoke_order, score_group_empi_match,
    };

    #[test]
    fn empi_auto_links_exact_mobile_dob_name_and_queues_partial_matches() {
        let a = BranchPatientRecord {
            branch_code: "MAIN".to_string(),
            local_uhid: "MB-0001".to_string(),
            abha_number: Some("91-1234-5678-9012".to_string()),
            mobile_digits: "9876543210".to_string(),
            dob_iso: "1985-04-12".to_string(),
            full_name: "Asha Sharma".to_string(),
        };
        let b = BranchPatientRecord {
            branch_code: "CITY-CLINIC".to_string(),
            local_uhid: "CC-0092".to_string(),
            abha_number: None,
            mobile_digits: "9876543210".to_string(),
            dob_iso: "1985-04-12".to_string(),
            full_name: "Asha Sharma".to_string(),
        };
        let auto = score_group_empi_match(&a, &b);
        assert_eq!(auto.tier, EmpiMatchTier::AutoLink);

        let partial = BranchPatientRecord {
            full_name: "A. Sharma".to_string(),
            ..b
        };
        assert_eq!(
            score_group_empi_match(&a, &partial).tier,
            EmpiMatchTier::HumanReviewQueue
        );
        assert_eq!(
            route_hub_and_spoke_order("SPOKE-2", "HUB-CENTRAL", true),
            "HUB-CENTRAL"
        );
        assert_eq!(
            route_hub_and_spoke_order("SPOKE-2", "HUB-CENTRAL", false),
            "SPOKE-2"
        );
    }
}
