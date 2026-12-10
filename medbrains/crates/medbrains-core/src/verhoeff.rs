//! Single canonical Verhoeff check-digit implementation for the hospital system.
//!
//! Used for Aadhaar numbers (12 digits), SNOMED CT identifiers (SCTIDs, 6–18
//! digits), and any fixed-length numeric identifiers carrying a trailing
//! Verhoeff check digit. Consolidating the tables here prevents subtle row
//! transcription drift across crates.

/// Verhoeff dihedral-group (`D5`) multiplication table.
const D: [[u8; 10]; 10] = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
    [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
    [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
    [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
    [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
    [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
    [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

/// Verhoeff position permutation table (`P[i][j] = P[i - 1][P[1][j]]`).
const P: [[u8; 10]; 8] = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
    [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
    [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
    [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
    [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
    [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/// Multiplicative inverse table in `D5`, used to derive a check digit.
const INV: [u8; 10] = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

/// Whether `digits` (each element in `0..=9`, check digit last) passes Verhoeff.
#[must_use]
pub fn is_valid_digits(digits: &[u8]) -> bool {
    if digits.is_empty() {
        return false;
    }
    let mut c = 0u8;
    for (i, &n) in digits.iter().rev().enumerate() {
        if n > 9 {
            return false;
        }
        c = D[usize::from(c)][usize::from(P[i % 8][usize::from(n)])];
    }
    c == 0
}

/// Whether `digits` (ASCII digits `'0'..='9'` only, check digit last) passes Verhoeff.
#[must_use]
pub fn is_valid(digits: &str) -> bool {
    if digits.is_empty() {
        return false;
    }
    let mut c = 0u8;
    for (i, ch) in digits.bytes().rev().enumerate() {
        let n = ch.wrapping_sub(b'0');
        if n > 9 {
            return false;
        }
        c = D[usize::from(c)][usize::from(P[i % 8][usize::from(n)])];
    }
    c == 0
}

/// Computes the trailing Verhoeff check digit (`0..=9`) for an ASCII-digit `payload`.
///
/// Returns `None` when `payload` is empty or contains non-digit bytes.
#[must_use]
pub fn check_digit(payload: &str) -> Option<u8> {
    if payload.is_empty() {
        return None;
    }
    let mut c = 0u8;
    for (i, ch) in payload.bytes().rev().enumerate() {
        let n = ch.wrapping_sub(b'0');
        if n > 9 {
            return None;
        }
        c = D[usize::from(c)][usize::from(P[(i + 1) % 8][usize::from(n)])];
    }
    Some(INV[usize::from(c)])
}

#[cfg(test)]
mod tests {
    use super::{D, INV, P, check_digit, is_valid, is_valid_digits};

    /// Builds a valid Verhoeff-terminated string from an ASCII-digit `payload`.
    fn with_check_digit(payload: &str) -> String {
        let digit = check_digit(payload).unwrap_or(10);
        format!("{payload}{digit}")
    }

    /// Asserts that `valid` passes and every single-digit slip and adjacent
    /// unequal transposition fails.
    fn assert_detects_slips_and_transpositions(valid: &str) {
        assert!(is_valid(valid), "{valid} must pass");
        let bytes = valid.as_bytes();
        for pos in 0..bytes.len() {
            for replacement in b'0'..=b'9' {
                if replacement == bytes[pos] {
                    continue;
                }
                let mut bad = bytes.to_vec();
                bad[pos] = replacement;
                let s = String::from_utf8(bad).unwrap_or_default();
                assert!(!is_valid(&s), "single-digit slip {s} must fail");
            }
        }
        for pos in 0..bytes.len().saturating_sub(1) {
            if bytes[pos] == bytes[pos + 1] {
                continue;
            }
            let mut bad = bytes.to_vec();
            bad.swap(pos, pos + 1);
            let s = String::from_utf8(bad).unwrap_or_default();
            assert!(!is_valid(&s), "transposition {s} must fail");
        }
    }

    /// Verifies the permutation power law and D5 inverse table mathematically.
    #[test]
    fn tables_satisfy_dihedral_group_and_permutation_laws() {
        for i in 1..8 {
            for j in 0..10 {
                let expected = P[i - 1][usize::from(P[1][j])];
                assert_eq!(P[i][j], expected, "P[{i}][{j}] mismatch");
            }
        }
        for x in 0..10 {
            assert_eq!(D[x][usize::from(INV[x])], 0, "INV[{x}] mismatch");
        }
    }

    /// Standard Verhoeff short vector (`236` -> check digit `3`) and malformed inputs.
    #[test]
    fn standard_vectors_and_invalid_inputs() {
        assert_eq!(check_digit("236"), Some(3));
        assert_detects_slips_and_transpositions("2363");
        assert!(!is_valid(""));
        assert!(!is_valid("23a3"));
        assert!(!is_valid("236 3"));
        assert_eq!(check_digit(""), None);
        assert_eq!(check_digit("12a"), None);
        assert!(!is_valid_digits(&[]));
        assert!(!is_valid_digits(&[2, 3, 6, 10]));
        assert!(is_valid_digits(&[2, 3, 6, 3]));
    }

    /// 12-digit Aadhaar and 14-digit ABHA-length numeric vectors pass and catch errors.
    #[test]
    fn aadhaar_twelve_digit_and_abha_fourteen_digit_vectors() {
        // Synthetic UIDAI-shape 12-digit Aadhaar test vector.
        assert_detects_slips_and_transpositions("499118665246");
        let aadhaar_12 = with_check_digit("23456789012");
        assert_eq!(aadhaar_12.len(), 12);
        assert_detects_slips_and_transpositions(&aadhaar_12);

        // Synthetic 14-digit ABHA-length numeric vector exercising all 8 P rows.
        let abha_14 = with_check_digit("9123456789012");
        assert_eq!(abha_14.len(), 14);
        assert_detects_slips_and_transpositions(&abha_14);
    }

    /// Published SNOMED CT metadata SCTIDs (8–18 digits) exercise every row of `P`.
    #[test]
    fn snomed_ct_sctid_vectors_pass() {
        for sctid in [
            "116680003",
            "900000000000003001",
            "900000000000013009",
            "138875005",
            "404684003",
            "71388002",
        ] {
            assert!(is_valid(sctid), "published SCTID {sctid} must pass");
        }
        assert!(!is_valid("116680004"));
    }
}
