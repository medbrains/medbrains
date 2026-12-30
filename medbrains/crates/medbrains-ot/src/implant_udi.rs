//! OT Implant GS1-128 / UDI Barcode Parser & Expiry Verification (`MB-283`).
//!
//! Extracts Application Identifiers `(01)` GTIN, `(17)` Expiry YYMMDD, `(10)` Lot/Batch,
//! and `(21)` Serial from scanned orthopedic/cardiac/ophthalmic implant barcodes so
//! every implanted prosthesis links permanently to the patient and OT bill.

use chrono::NaiveDate;
use serde::{Deserialize, Serialize};

/// Parsed GS1-128 UDI implant barcode fields.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedImplantUdi {
    pub gtin: String,
    pub expiry_date: Option<NaiveDate>,
    pub lot_number: Option<String>,
    pub serial_number: Option<String>,
    pub is_expired: bool,
}

/// Parses a GS1 `YYMMDD` date token into a `NaiveDate` (`DD == 00` means end of month).
fn parse_gs1_expiry(yymmdd: &str) -> Option<NaiveDate> {
    if yymmdd.len() != 6 || !yymmdd.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let year: i32 = 2000 + yymmdd[0..2].parse::<i32>().ok()?;
    let month: u32 = yymmdd[2..4].parse::<u32>().ok()?;
    let raw_day: u32 = yymmdd[4..6].parse::<u32>().ok()?;
    let day = if raw_day == 0 { 28 } else { raw_day };
    NaiveDate::from_ymd_opt(year, month, day)
}

/// Parses a parenthesized GS1-128 UDI string (e.g. `(01)08901234567890(17)271231(10)LOT99(21)SN42`).
#[must_use]
pub fn parse_gs1_implant_udi(barcode: &str, today: NaiveDate) -> Option<ParsedImplantUdi> {
    let mut gtin = None;
    let mut expiry_date = None;
    let mut lot_number = None;
    let mut serial_number = None;

    for segment in barcode.trim().split('(').filter(|s| !s.is_empty()) {
        let Some((ai, val)) = segment.split_once(')') else {
            continue;
        };
        let value = val.trim();
        match ai {
            "01" if value.len() == 14 => gtin = Some(value.to_string()),
            "17" => expiry_date = parse_gs1_expiry(value),
            "10" if !value.is_empty() => lot_number = Some(value.to_string()),
            "21" if !value.is_empty() => serial_number = Some(value.to_string()),
            _ => {}
        }
    }

    let gtin = gtin?;
    let is_expired = expiry_date.is_some_and(|exp| exp < today);
    Some(ParsedImplantUdi {
        gtin,
        expiry_date,
        lot_number,
        serial_number,
        is_expired,
    })
}

#[cfg(test)]
mod tests {
    use super::parse_gs1_implant_udi;
    use chrono::NaiveDate;

    #[test]
    fn parses_gs1_implant_gtin_expiry_lot_serial_and_flags_expired() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 10).unwrap_or_default();
        let ok = parse_gs1_implant_udi("(01)08901234567890(17)280630(10)STENT99(21)SN12345", today);
        assert!(ok.is_some());
        if let Some(p) = ok {
            assert_eq!(p.gtin, "08901234567890");
            assert_eq!(p.lot_number.as_deref(), Some("STENT99"));
            assert_eq!(p.serial_number.as_deref(), Some("SN12345"));
            assert!(!p.is_expired);
        }

        let expired = parse_gs1_implant_udi("(01)08901234567890(17)261101(10)OLD1", today);
        assert!(expired.is_some_and(|p| p.is_expired));
    }
}
