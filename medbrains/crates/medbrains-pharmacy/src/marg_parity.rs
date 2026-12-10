//! Indian retail/hospital pharmacy Marg ERP parity utilities (`MB-261`).
//!
//! Provides pure domain calculations for:
//! - Free-goods purchase schemes (`10+1`, `10+2`) with trade discount dilution.
//! - Rack / shelf / bin physical stock location normalization and validation.
//! - Purchase-return debit note tax splitting (intra-state vs inter-state) and credit reconciliation.
//! - Distributor CSV invoice parsing (`item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn`).

use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::fmt;

#[path = "marg_parity_csv.rs"]
mod marg_parity_csv;
pub use marg_parity_csv::{
    DistributorBillRow, MAX_DISTRIBUTOR_CSV_ROWS, parse_distributor_bill_csv,
};

/// Currency rounding decimal places for invoice totals.
const MONEY_SCALE: u32 = 2;
/// High-precision decimal places for diluted effective unit cost.
const UNIT_COST_SCALE: u32 = 4;
/// Maximum length of an individual rack, shelf, or bin code segment.
const MAX_LOCATION_SEGMENT_LEN: usize = 16;

/// Domain errors returned by Marg parity calculators and parsers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum MargParityError {
    /// Numeric argument is out of valid domain range.
    InvalidInput(String),
    /// Rack, shelf, or bin segment failed normalization/validation.
    InvalidRackLocation(String),
    /// Distributor CSV header or row is malformed.
    CsvParse {
        /// 1-based line number where parsing failed.
        line: usize,
        /// Human-readable reason for rejection.
        reason: String,
    },
}

impl fmt::Display for MargParityError {
    /// Formats a `MargParityError` for logs and user-facing error banners.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidInput(msg) => write!(f, "invalid input: {msg}"),
            Self::InvalidRackLocation(msg) => write!(f, "invalid rack location: {msg}"),
            Self::CsvParse { line, reason } => write!(f, "CSV line {line}: {reason}"),
        }
    }
}

impl std::error::Error for MargParityError {}

/// Effective unit cost breakdown for a Marg-style `billed + free` purchase scheme.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SchemeCostResult {
    /// Total physical units received (`billed_qty + free_qty`).
    pub total_units: u32,
    /// Gross billed amount before trade discount (`unit_rate * billed_qty`).
    pub gross_billed: Decimal,
    /// Trade discount deducted from `gross_billed`.
    pub trade_discount_amount: Decimal,
    /// Net billed payable before tax (`gross_billed - trade_discount_amount`).
    pub net_billed: Decimal,
    /// Diluted effective landed cost per physical unit (`net_billed / total_units`).
    pub effective_unit_cost: Decimal,
}

/// Computes diluted effective unit cost for `billed_qty + free_qty` schemes (e.g., `10+1`, `10+2`).
///
/// Formula: `net_billed = (unit_rate * billed_qty) * (1 - trade_discount_pct / 100)`,
/// `effective_unit_cost = net_billed / (billed_qty + free_qty)`.
///
/// # Errors
/// Returns `MargParityError::InvalidInput` if `billed_qty == 0`, `unit_rate < 0`,
/// or `trade_discount_pct` is outside `0..=100`.
pub fn compute_scheme_effective_unit_cost(
    unit_rate: Decimal,
    billed_qty: u32,
    free_qty: u32,
    trade_discount_pct: Decimal,
) -> Result<SchemeCostResult, MargParityError> {
    let hundred = Decimal::from(100);
    if unit_rate < Decimal::ZERO {
        return Err(MargParityError::InvalidInput(
            "unit_rate cannot be negative".into(),
        ));
    }
    if billed_qty == 0 {
        return Err(MargParityError::InvalidInput(
            "billed_qty must be at least 1".into(),
        ));
    }
    if trade_discount_pct < Decimal::ZERO || trade_discount_pct > hundred {
        return Err(MargParityError::InvalidInput(
            "trade_discount_pct must be between 0 and 100".into(),
        ));
    }
    let total_units = billed_qty
        .checked_add(free_qty)
        .ok_or_else(|| MargParityError::InvalidInput("total units overflow".into()))?;
    let gross_billed = (unit_rate * Decimal::from(billed_qty)).round_dp(MONEY_SCALE);
    let trade_discount_amount = (gross_billed * trade_discount_pct / hundred).round_dp(MONEY_SCALE);
    let net_billed = (gross_billed - trade_discount_amount).round_dp(MONEY_SCALE);
    let effective_unit_cost = (net_billed / Decimal::from(total_units)).round_dp(UNIT_COST_SCALE);
    Ok(SchemeCostResult {
        total_units,
        gross_billed,
        trade_discount_amount,
        net_billed,
        effective_unit_cost,
    })
}

/// Physical pharmacy shelf address (`rack`, `shelf`, `bin`) normalized to uppercase tokens.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct RackLocation {
    /// Rack identifier (e.g., `"R01"`).
    pub rack: String,
    /// Shelf level within the rack (e.g., `"S02"`).
    pub shelf: String,
    /// Bin or slot identifier (e.g., `"B04"`).
    pub bin: String,
}

/// Validates and uppercases one rack/shelf/bin code segment.
fn normalize_location_segment(label: &str, raw: &str) -> Result<String, MargParityError> {
    let clean = raw.trim().to_ascii_uppercase();
    if clean.is_empty() || clean.len() > MAX_LOCATION_SEGMENT_LEN {
        return Err(MargParityError::InvalidRackLocation(format!(
            "{label} must be 1..={MAX_LOCATION_SEGMENT_LEN} characters"
        )));
    }
    if !clean
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.')
    {
        return Err(MargParityError::InvalidRackLocation(format!(
            "{label} contains unsupported characters: {clean}"
        )));
    }
    Ok(clean)
}

impl RackLocation {
    /// Normalizes and validates separate `rack`, `shelf`, and `bin` segments.
    ///
    /// # Errors
    /// Returns `MargParityError::InvalidRackLocation` if any segment is empty, too long, or invalid.
    pub fn normalize(rack: &str, shelf: &str, bin: &str) -> Result<Self, MargParityError> {
        Ok(Self {
            rack: normalize_location_segment("rack", rack)?,
            shelf: normalize_location_segment("shelf", shelf)?,
            bin: normalize_location_segment("bin", bin)?,
        })
    }

    /// Parses a hyphen- or slash-delimited location string (`"r01-s02-b03"` or `"R1/S2/B3"`).
    ///
    /// # Errors
    /// Returns `MargParityError::InvalidRackLocation` unless exactly three valid segments exist.
    pub fn parse(raw: &str) -> Result<Self, MargParityError> {
        let parts: Vec<&str> = raw.trim().split(['-', '/', ':']).collect();
        if parts.len() != 3 {
            return Err(MargParityError::InvalidRackLocation(
                "expected 3 segments formatted as RACK-SHELF-BIN".into(),
            ));
        }
        Self::normalize(parts[0], parts[1], parts[2])
    }

    /// Returns the canonical hyphenated code (e.g., `"R01-S02-B03"`).
    #[must_use]
    pub fn canonical_code(&self) -> String {
        format!("{}-{}-{}", self.rack, self.shelf, self.bin)
    }
}

/// Tax supply mode determining intra-state (half/half split) vs inter-state (integrated) tax.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GstSupplyMode {
    /// Same-state supplier: tax splits evenly into central + state components.
    IntraState,
    /// Cross-state supplier: full tax posts to integrated tax component.
    InterState,
}

/// One returned batch line included in a distributor purchase-return debit note.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PurchaseReturnLine {
    /// Units being returned to the distributor.
    pub qty: u32,
    /// Net purchase rate per unit (excluding tax).
    pub unit_rate: Decimal,
    /// Applicable GST rate percentage (e.g., `5`, `12`, `18`).
    pub gst_pct: Decimal,
}

/// Calculated purchase-return debit note with tax split and credit-note reconciliation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct PurchaseReturnDebitNote {
    /// Sum of pre-tax return line values.
    pub taxable_value: Decimal,
    /// Central tax component (intra-state returns only).
    pub cgst_amount: Decimal,
    /// State tax component (intra-state returns only).
    pub sgst_amount: Decimal,
    /// Integrated tax component (inter-state returns only).
    pub igst_amount: Decimal,
    /// Total tax across all returned lines.
    pub total_tax: Decimal,
    /// Gross debit note amount (`taxable_value + total_tax`).
    pub gross_debit_value: Decimal,
    /// Credit note value already received/adjusted from distributor.
    pub prior_credit_applied: Decimal,
    /// Remaining receivable balance (`gross_debit_value - prior_credit_applied`).
    pub net_balance_receivable: Decimal,
}

/// Computes a purchase-return debit note with GST split and credit-note reconciliation.
///
/// # Errors
/// Returns `MargParityError::InvalidInput` if `lines` is empty or contains negative amounts.
pub fn calculate_purchase_return_debit_note(
    lines: &[PurchaseReturnLine],
    supply_mode: GstSupplyMode,
    prior_credit_applied: Decimal,
) -> Result<PurchaseReturnDebitNote, MargParityError> {
    if lines.is_empty() {
        return Err(MargParityError::InvalidInput(
            "at least one return line is required".into(),
        ));
    }
    if prior_credit_applied < Decimal::ZERO {
        return Err(MargParityError::InvalidInput(
            "prior_credit_applied cannot be negative".into(),
        ));
    }
    let hundred = Decimal::from(100);
    let two = Decimal::from(2);
    let mut taxable_value = Decimal::ZERO;
    let mut total_tax = Decimal::ZERO;
    for line in lines {
        if line.qty == 0 || line.unit_rate < Decimal::ZERO || line.gst_pct < Decimal::ZERO {
            return Err(MargParityError::InvalidInput(
                "return line qty must be > 0 and rate/tax non-negative".into(),
            ));
        }
        let line_taxable = (line.unit_rate * Decimal::from(line.qty)).round_dp(MONEY_SCALE);
        let line_tax = (line_taxable * line.gst_pct / hundred).round_dp(MONEY_SCALE);
        taxable_value += line_taxable;
        total_tax += line_tax;
    }
    let (cgst_amount, sgst_amount, igst_amount) = match supply_mode {
        GstSupplyMode::IntraState => {
            let half = (total_tax / two).round_dp(MONEY_SCALE);
            let remainder = (total_tax - half).round_dp(MONEY_SCALE);
            (half, remainder, Decimal::ZERO)
        }
        GstSupplyMode::InterState => (Decimal::ZERO, Decimal::ZERO, total_tax),
    };
    let gross_debit_value = (taxable_value + total_tax).round_dp(MONEY_SCALE);
    let net_balance_receivable = (gross_debit_value - prior_credit_applied).round_dp(MONEY_SCALE);
    Ok(PurchaseReturnDebitNote {
        taxable_value,
        cgst_amount,
        sgst_amount,
        igst_amount,
        total_tax,
        gross_debit_value,
        prior_credit_applied,
        net_balance_receivable,
    })
}

#[cfg(test)]
#[path = "marg_parity_tests.rs"]
mod marg_parity_tests;
