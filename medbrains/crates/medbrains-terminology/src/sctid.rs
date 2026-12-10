//! SNOMED CT identifiers (SCTIDs).
//!
//! An SCTID is 6–18 digits ending in a Verhoeff check digit. Checking it at
//! the boundary turns a mistyped code into a clear refusal instead of a
//! silent "no such concept". Identifiers travel as strings in JSON: they
//! exceed 2^53, and a JavaScript client would round them into a different
//! concept.

/// Parse a caller-supplied SCTID: 6–18 digits with a valid check digit.
///
/// Returns `None` for anything else — the caller says "not a SNOMED CT
/// identifier" rather than looking it up.
pub fn parse_sctid(value: &str) -> Option<i64> {
    let value = value.trim();
    if !(6..=18).contains(&value.len()) || !value.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if value.starts_with('0') || !medbrains_core::verhoeff::is_valid(value) {
        return None;
    }
    value.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::parse_sctid;

    #[test]
    fn accepts_published_metadata_ids() {
        // Metadata identifiers every RF2 release uses (IS-A, FSN, synonym).
        assert_eq!(parse_sctid("116680003"), Some(116_680_003));
        assert_eq!(
            parse_sctid("900000000000003001"),
            Some(900_000_000_000_003_001)
        );
        assert_eq!(
            parse_sctid(" 900000000000013009 "),
            Some(900_000_000_000_013_009)
        );
        // The root and two top-level ids exercise every row of the table.
        assert_eq!(parse_sctid("138875005"), Some(138_875_005));
        assert_eq!(parse_sctid("404684003"), Some(404_684_003));
        assert_eq!(parse_sctid("71388002"), Some(71_388_002));
    }

    #[test]
    fn rejects_bad_check_digit_and_shapes() {
        assert_eq!(parse_sctid("116680004"), None, "one digit off");
        assert_eq!(parse_sctid("12345"), None, "too short");
        assert_eq!(parse_sctid("1166800O3"), None, "letter");
        assert_eq!(parse_sctid("0116680003"), None, "leading zero");
        assert_eq!(parse_sctid(""), None);
    }
}
