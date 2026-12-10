//! Check-digit tests that tell a real identifier from a number that merely has
//! its length: Verhoeff for Aadhaar, Luhn for payment cards.

use crate::verhoeff;

/// Extracts ASCII digits `0..=9` from `s`, ignoring formatting separators.
fn digits(s: &str) -> Vec<u8> {
    s.bytes()
        .filter(u8::is_ascii_digit)
        .map(|b| b - b'0')
        .collect()
}

/// A 12-digit number whose Verhoeff check digit holds, and which does not
/// start with 0 or 1 (UIDAI never issues those) — the shape of an Aadhaar.
#[must_use]
pub(super) fn is_aadhaar(s: &str) -> bool {
    let d = digits(s);
    d.len() == 12 && d[0] >= 2 && verhoeff::is_valid_digits(&d)
}

/// A 13–19 digit number whose Luhn check holds — the shape of a card number.
#[must_use]
pub(super) fn is_card(s: &str) -> bool {
    let d = digits(s);
    if !(13..=19).contains(&d.len()) {
        return false;
    }
    let sum: u32 = d
        .iter()
        .rev()
        .enumerate()
        .map(|(i, &n)| {
            let n = u32::from(n);
            if i % 2 == 1 {
                let x = n * 2;
                if x > 9 { x - 9 } else { x }
            } else {
                n
            }
        })
        .sum();
    sum.is_multiple_of(10)
}

#[cfg(test)]
mod tests {
    use super::{is_aadhaar, is_card};

    #[test]
    fn verhoeff_tells_an_aadhaar_from_any_twelve_digits() {
        // A UIDAI-published test number shape: valid check digit.
        assert!(is_aadhaar("4991 1866 5246"));
        assert!(!is_aadhaar("4991 1866 5247"));
        assert!(!is_aadhaar("1234 5678 9012"));
    }

    #[test]
    fn luhn_tells_a_card_from_any_sixteen_digits() {
        assert!(is_card("4111 1111 1111 1111"));
        assert!(!is_card("4111 1111 1111 1112"));
    }
}
