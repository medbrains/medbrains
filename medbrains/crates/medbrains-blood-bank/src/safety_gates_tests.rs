#![cfg(test)]

use crate::issue_gates::xm_refusal;
use crate::safety_gates::return_refusal;

/// Proves cold-chain, expiry, and terminal-status rules block unsafe blood return restocking.
#[test]
fn return_acceptance_blocks_unsafe_units() {
    assert!(return_refusal("issued", false, Some(true), Some(0)).is_none());
    assert!(return_refusal("issued", false, Some(true), Some(20)).is_none());
    assert!(return_refusal("returned", false, Some(true), Some(30)).is_none());
    for bad in [
        "transfused",
        "discarded",
        "expired",
        "quarantined",
        "available",
    ] {
        assert!(return_refusal(bad, false, Some(true), Some(10)).is_some());
    }
    assert!(return_refusal("issued", true, Some(true), Some(10)).is_some());
    assert!(return_refusal("issued", false, Some(false), Some(10)).is_some());
    assert!(return_refusal("issued", false, None, Some(10)).is_some());
    assert!(return_refusal("issued", false, Some(true), Some(31)).is_some());
    assert!(return_refusal("issued", false, Some(true), Some(-1)).is_some());
    assert!(return_refusal("issued", false, Some(true), None).is_some());
}

/// Proves incompatible, issued, and cancelled crossmatches are terminal and cannot be flipped.
#[test]
fn incompatible_crossmatch_cannot_flip_to_compatible() {
    assert!(xm_refusal("incompatible", Some("compatible"), None).is_some());
    assert!(xm_refusal("incompatible", Some("testing"), None).is_some());
    assert!(xm_refusal("incompatible", None, Some("compatible")).is_some());
    assert!(xm_refusal("cancelled", Some("compatible"), None).is_some());
    assert!(xm_refusal("issued", Some("compatible"), None).is_some());
    assert!(xm_refusal("requested", Some("issued"), None).is_some());
    assert!(xm_refusal("requested", Some("bogus"), None).is_some());
    assert!(xm_refusal("testing", Some("compatible"), Some("incompatible")).is_some());
    assert!(xm_refusal("requested", Some("testing"), None).is_none());
    assert!(xm_refusal("testing", Some("compatible"), Some("compatible")).is_none());
    assert!(xm_refusal("compatible", None, None).is_none());
    assert!(xm_refusal("compatible", Some("compatible"), None).is_none());
    assert!(xm_refusal("compatible", Some("issued"), None).is_none());
}
