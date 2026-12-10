//! Marg/pharma distributor CSV invoice parser (`MB-261`).
//!
//! Parses standard Indian pharma distributor invoice files with header
//! `item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn`.

use super::MargParityError;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

/// Maximum rows parsed from one distributor CSV invoice (NASA Power-of-Ten bound).
pub const MAX_DISTRIBUTOR_CSV_ROWS: usize = 5_000;

/// One parsed line item from a distributor CSV invoice (`item_name,batch,expiry,qty,...`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DistributorBillRow {
    /// Trade/product name from the distributor bill.
    pub item_name: String,
    /// Manufacturer batch number.
    pub batch: String,
    /// Expiry date text (e.g., `"2027-08-31"` or `"08/2027"`).
    pub expiry: String,
    /// Billed quantity.
    pub qty: u32,
    /// Scheme free quantity (`0` if no scheme).
    pub free_qty: u32,
    /// Maximum Retail Price per unit.
    pub mrp: Decimal,
    /// Price To Retailer (purchase rate) per unit.
    pub ptr: Decimal,
    /// Applicable GST rate percentage.
    pub gst_pct: Decimal,
    /// HSN commodity code.
    pub hsn: String,
}

/// Splits one CSV line supporting double-quoted fields containing commas.
fn split_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    for ch in line.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            ',' if !in_quotes => {
                fields.push(current.trim().to_string());
                current.clear();
            }
            _ => current.push(ch),
        }
    }
    fields.push(current.trim().to_string());
    fields
}

/// Parses a single non-header CSV row into a validated `DistributorBillRow`.
fn parse_csv_row(line_no: usize, cols: &[String]) -> Result<DistributorBillRow, MargParityError> {
    if cols.len() != 9 {
        return Err(MargParityError::CsvParse {
            line: line_no,
            reason: format!("expected 9 columns, found {}", cols.len()),
        });
    }
    let err = |reason: &str| MargParityError::CsvParse {
        line: line_no,
        reason: reason.to_string(),
    };
    if cols[0].is_empty() || cols[1].is_empty() || cols[2].is_empty() || cols[8].is_empty() {
        return Err(err("item_name, batch, expiry, and hsn must be non-empty"));
    }
    let qty: u32 = cols[3].parse().map_err(|_| err("invalid qty"))?;
    let free_qty: u32 = cols[4].parse().map_err(|_| err("invalid free_qty"))?;
    let mrp: Decimal = cols[5].parse().map_err(|_| err("invalid mrp"))?;
    let ptr: Decimal = cols[6].parse().map_err(|_| err("invalid ptr"))?;
    let gst_pct: Decimal = cols[7].parse().map_err(|_| err("invalid gst_pct"))?;
    if qty == 0
        || mrp < Decimal::ZERO
        || ptr < Decimal::ZERO
        || ptr > mrp
        || gst_pct < Decimal::ZERO
    {
        return Err(err("qty must be > 0, prices non-negative, and ptr <= mrp"));
    }
    Ok(DistributorBillRow {
        item_name: cols[0].clone(),
        batch: cols[1].clone(),
        expiry: cols[2].clone(),
        qty,
        free_qty,
        mrp,
        ptr,
        gst_pct,
        hsn: cols[8].clone(),
    })
}

/// Parses a Marg/pharma distributor invoice CSV with required header
/// `item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn`.
///
/// # Errors
/// Returns `MargParityError::CsvParse` when the header is missing/wrong, row count exceeds
/// `MAX_DISTRIBUTOR_CSV_ROWS`, or any data row fails validation.
pub fn parse_distributor_bill_csv(
    csv_text: &str,
) -> Result<Vec<DistributorBillRow>, MargParityError> {
    const EXPECTED: [&str; 9] = [
        "item_name",
        "batch",
        "expiry",
        "qty",
        "free_qty",
        "mrp",
        "ptr",
        "gst_pct",
        "hsn",
    ];
    let mut lines = csv_text
        .lines()
        .enumerate()
        .filter(|(_, l)| !l.trim().is_empty());
    let Some((header_idx, header_line)) = lines.next() else {
        return Err(MargParityError::CsvParse {
            line: 1,
            reason: "empty CSV input".into(),
        });
    };
    let headers: Vec<String> = split_csv_line(header_line)
        .into_iter()
        .map(|h| h.to_ascii_lowercase())
        .collect();
    if headers.len() != EXPECTED.len() || headers.iter().zip(EXPECTED).any(|(a, b)| a != b) {
        return Err(MargParityError::CsvParse {
            line: header_idx + 1,
            reason: format!("header must be {}", EXPECTED.join(",")),
        });
    }
    let mut rows = Vec::new();
    for (idx, raw_line) in lines {
        if rows.len() >= MAX_DISTRIBUTOR_CSV_ROWS {
            return Err(MargParityError::CsvParse {
                line: idx + 1,
                reason: format!("exceeded max {MAX_DISTRIBUTOR_CSV_ROWS} rows"),
            });
        }
        let cols = split_csv_line(raw_line);
        rows.push(parse_csv_row(idx + 1, &cols)?);
    }
    Ok(rows)
}
