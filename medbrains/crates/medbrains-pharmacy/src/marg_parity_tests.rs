#![cfg(test)]

use super::{
    GstSupplyMode, MargParityError, PurchaseReturnLine, RackLocation,
    calculate_purchase_return_debit_note, compute_scheme_effective_unit_cost,
    parse_distributor_bill_csv,
};
use rust_decimal::Decimal;
use std::str::FromStr;

/// Helper parsing a `Decimal` string cleanly in tests without unwrap.
fn dec(raw: &str) -> Decimal {
    Decimal::from_str(raw).unwrap_or(Decimal::ZERO)
}

/// Validates 10+1 and 10+2 scheme effective unit cost dilution with and without trade discount.
#[test]
fn scheme_effective_unit_cost_dilution() {
    let ten_plus_one = compute_scheme_effective_unit_cost(dec("110"), 10, 1, Decimal::ZERO);
    assert!(ten_plus_one.is_ok());
    if let Ok(res) = ten_plus_one {
        assert_eq!(res.total_units, 11);
        assert_eq!(res.gross_billed, dec("1100.00"));
        assert_eq!(res.net_billed, dec("1100.00"));
        assert_eq!(res.effective_unit_cost, dec("100.0000"));
    }

    let ten_plus_two_disc = compute_scheme_effective_unit_cost(dec("120"), 10, 2, dec("10"));
    assert!(ten_plus_two_disc.is_ok());
    if let Ok(res) = ten_plus_two_disc {
        assert_eq!(res.total_units, 12);
        assert_eq!(res.gross_billed, dec("1200.00"));
        assert_eq!(res.trade_discount_amount, dec("120.00"));
        assert_eq!(res.net_billed, dec("1080.00"));
        assert_eq!(res.effective_unit_cost, dec("90.0000"));
    }

    assert!(matches!(
        compute_scheme_effective_unit_cost(dec("100"), 0, 1, Decimal::ZERO),
        Err(MargParityError::InvalidInput(_))
    ));
    assert!(matches!(
        compute_scheme_effective_unit_cost(dec("100"), 10, 0, dec("105")),
        Err(MargParityError::InvalidInput(_))
    ));
}

/// Validates rack/shelf/bin normalization, canonical codes, and malformed rejection.
#[test]
fn rack_location_normalization_and_validation() {
    let parsed = RackLocation::parse(" r01 / s02 / b04 ");
    assert!(parsed.is_ok());
    if let Ok(loc) = parsed {
        assert_eq!(loc.rack, "R01");
        assert_eq!(loc.shelf, "S02");
        assert_eq!(loc.bin, "B04");
        assert_eq!(loc.canonical_code(), "R01-S02-B04");
    }

    assert!(matches!(
        RackLocation::parse("R01-S02"),
        Err(MargParityError::InvalidRackLocation(_))
    ));
    assert!(matches!(
        RackLocation::normalize("R01", "", "B01"),
        Err(MargParityError::InvalidRackLocation(_))
    ));
    assert!(matches!(
        RackLocation::normalize("R01", "S@2", "B01"),
        Err(MargParityError::InvalidRackLocation(_))
    ));
}

/// Validates intra-state (CGST/SGST) vs inter-state (IGST) debit note tax split and reconciliation.
#[test]
fn purchase_return_debit_note_gst_and_reconciliation() {
    let lines = vec![
        PurchaseReturnLine {
            qty: 10,
            unit_rate: dec("100.00"),
            gst_pct: dec("12"),
        },
        PurchaseReturnLine {
            qty: 5,
            unit_rate: dec("40.00"),
            gst_pct: dec("5"),
        },
    ];

    let intra = calculate_purchase_return_debit_note(&lines, GstSupplyMode::IntraState, dec("500"));
    assert!(intra.is_ok());
    if let Ok(note) = intra {
        assert_eq!(note.taxable_value, dec("1200.00"));
        assert_eq!(note.total_tax, dec("130.00"));
        assert_eq!(note.cgst_amount, dec("65.00"));
        assert_eq!(note.sgst_amount, dec("65.00"));
        assert_eq!(note.igst_amount, Decimal::ZERO);
        assert_eq!(note.gross_debit_value, dec("1330.00"));
        assert_eq!(note.net_balance_receivable, dec("830.00"));
    }

    let inter =
        calculate_purchase_return_debit_note(&lines, GstSupplyMode::InterState, Decimal::ZERO);
    assert!(inter.is_ok());
    if let Ok(note) = inter {
        assert_eq!(note.cgst_amount, Decimal::ZERO);
        assert_eq!(note.sgst_amount, Decimal::ZERO);
        assert_eq!(note.igst_amount, dec("130.00"));
        assert_eq!(note.net_balance_receivable, dec("1330.00"));
    }

    assert!(
        calculate_purchase_return_debit_note(&[], GstSupplyMode::IntraState, Decimal::ZERO)
            .is_err()
    );
}

/// Validates Marg distributor CSV invoice parsing including quoted item names and bad rows.
#[test]
fn distributor_bill_csv_parsing() {
    let csv = "\
item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn
\"Paracetamol 500mg, Strip\",PCM2409,2027-08-31,10,1,32.50,24.00,12,30049099
Amoxicillin 500mg,AMX112,2026-12-31,20,2,110.00,82.50,12,30041020
";
    let parsed = parse_distributor_bill_csv(csv);
    assert!(parsed.is_ok());
    if let Ok(rows) = parsed {
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].item_name, "Paracetamol 500mg, Strip");
        assert_eq!(rows[0].qty, 10);
        assert_eq!(rows[0].free_qty, 1);
        assert_eq!(rows[0].ptr, dec("24.00"));
        assert_eq!(rows[1].hsn, "30041020");
    }

    let bad_ptr = "\
item_name,batch,expiry,qty,free_qty,mrp,ptr,gst_pct,hsn
BadDrug,B1,2027-01-01,10,0,50.00,60.00,12,3004
";
    assert!(matches!(
        parse_distributor_bill_csv(bad_ptr),
        Err(MargParityError::CsvParse { line: 2, .. })
    ));

    let bad_header = "name,batch,qty\nFoo,B1,10\n";
    assert!(matches!(
        parse_distributor_bill_csv(bad_header),
        Err(MargParityError::CsvParse { line: 1, .. })
    ));
}
