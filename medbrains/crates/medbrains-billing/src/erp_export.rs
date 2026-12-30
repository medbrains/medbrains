//! Real TallyPrime XML, Zoho Books CSV, and SAP FI double-entry ERP exports (`MB-277`).
//!
//! Replaces the legacy JSON stub in `accounting.rs` with balanced (`debit == credit`),
//! XML-escaped, RFC-4180 CSV, downloadable accounting batches.

use chrono::NaiveDate;
use medbrains_core::billing::ErpExportLog;
use medbrains_server_core::error::AppError;
use rust_decimal::Decimal;
use std::fmt::Write as _;
use uuid::Uuid;

/// Issued invoice row fetched for ERP accounting voucher generation.
#[derive(Debug, sqlx::FromRow)]
pub(crate) struct ErpInvoiceRow {
    pub id: Uuid,
    pub invoice_number: String,
    pub issued_date: NaiveDate,
    pub party_name: String,
    pub subtotal: Decimal,
    pub cgst_amount: Decimal,
    pub sgst_amount: Decimal,
    pub igst_amount: Decimal,
    pub cess_amount: Decimal,
    pub discount_amount: Decimal,
    pub paid_amount: Decimal,
    pub status: String,
}

/// Generated ERP file payload with double-entry balance totals.
#[derive(Debug)]
pub(crate) struct GeneratedErpExport {
    pub format: &'static str,
    pub filename: String,
    pub mime_type: &'static str,
    pub content: String,
    pub total_debit: Decimal,
    pub total_credit: Decimal,
}

/// Escapes special XML characters in TallyPrime voucher values.
fn xml_escape(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

/// Escapes a value per RFC 4180 CSV rules (also neutralising spreadsheet formula prefixes).
fn csv_escape(raw: &str) -> String {
    let safe = if raw.starts_with(['=', '+', '-', '@']) {
        format!("'{raw}")
    } else {
        raw.to_string()
    };
    if safe.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", safe.replace('"', "\"\""))
    } else {
        safe
    }
}

/// Appends one balanced TallyPrime `ALLLEDGERENTRIES.LIST` entry.
fn push_tally_ledger(buf: &mut String, ledger: &str, is_deemed_positive: bool, amount: Decimal) {
    if amount.is_zero() {
        return;
    }
    let signed = if is_deemed_positive { -amount } else { amount };
    let flag = if is_deemed_positive { "Yes" } else { "No" };
    let _ = write!(
        buf,
        "<ALLLEDGERENTRIES.LIST><LEDGERNAME>{}</LEDGERNAME>\
         <ISDEEMEDPOSITIVE>{flag}</ISDEEMEDPOSITIVE>\
         <AMOUNT>{signed}</AMOUNT></ALLLEDGERENTRIES.LIST>",
        xml_escape(ledger),
    );
}

/// Builds a valid, balanced TallyPrime XML import envelope for hospital sales vouchers.
pub(crate) fn build_tally_xml(rows: &[ErpInvoiceRow]) -> GeneratedErpExport {
    let mut xml = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\
         <ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>\
         <BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>",
    );
    let mut total_debit = Decimal::ZERO;
    let mut total_credit = Decimal::ZERO;

    for row in rows {
        let tax_sum = row.cgst_amount + row.sgst_amount + row.igst_amount + row.cess_amount;
        let gross_credit = row.subtotal + tax_sum;
        let discount = row.discount_amount.max(Decimal::ZERO).min(gross_credit);
        let receivable = (gross_credit - discount).max(Decimal::ZERO);
        total_debit += receivable + discount;
        total_credit += gross_credit;

        let tally_date = row.issued_date.format("%Y%m%d");
        let _ = write!(
            xml,
            "<TALLYMESSAGE xmlns:UDF=\"TallyUDF\">\
             <VOUCHER VCHTYPE=\"Sales\" ACTION=\"Create\">\
             <DATE>{tally_date}</DATE>\
             <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>\
             <VOUCHERNUMBER>{}</VOUCHERNUMBER>\
             <PARTYLEDGERNAME>{}</PARTYLEDGERNAME>",
            xml_escape(&row.invoice_number),
            xml_escape(&row.party_name),
        );
        push_tally_ledger(&mut xml, &row.party_name, true, receivable);
        push_tally_ledger(&mut xml, "Discount Allowed", true, discount);
        push_tally_ledger(&mut xml, "Hospital Revenue", false, row.subtotal);
        push_tally_ledger(&mut xml, "Output CGST", false, row.cgst_amount); // world-ok: Indian TallyPrime GST ledger name
        push_tally_ledger(&mut xml, "Output SGST", false, row.sgst_amount); // world-ok: Indian TallyPrime GST ledger name
        push_tally_ledger(&mut xml, "Output IGST", false, row.igst_amount); // world-ok: Indian TallyPrime GST ledger name
        push_tally_ledger(&mut xml, "Output Cess", false, row.cess_amount);
        xml.push_str("</VOUCHER></TALLYMESSAGE>");
    }

    xml.push_str("</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>");
    GeneratedErpExport {
        format: "tally_xml",
        filename: "medbrains-tally-vouchers.xml".to_string(),
        mime_type: "application/xml;charset=utf-8",
        content: xml,
        total_debit,
        total_credit,
    }
}

/// Builds a Zoho Books invoice import CSV.
pub(crate) fn build_zoho_csv(rows: &[ErpInvoiceRow]) -> GeneratedErpExport {
    let mut csv = String::from(
        "Invoice Date,Invoice Number,Customer Name,SubTotal,CGST,SGST,IGST,Cess,Discount,Total,Paid,Balance,Status\n", // world-ok: Indian Zoho Books GST CSV columns
    );
    let mut total_debit = Decimal::ZERO;
    let mut total_credit = Decimal::ZERO;

    for r in rows {
        let tax_sum = r.cgst_amount + r.sgst_amount + r.igst_amount + r.cess_amount;
        let gross = r.subtotal + tax_sum;
        let discount = r.discount_amount.max(Decimal::ZERO).min(gross);
        let net = (gross - discount).max(Decimal::ZERO);
        let balance = (net - r.paid_amount).max(Decimal::ZERO);
        total_debit += net + discount;
        total_credit += gross;
        let _ = writeln!(
            csv,
            "{},{},{},{},{},{},{},{},{},{},{},{},{}",
            r.issued_date,
            csv_escape(&r.invoice_number),
            csv_escape(&r.party_name),
            r.subtotal,
            r.cgst_amount,
            r.sgst_amount,
            r.igst_amount,
            r.cess_amount,
            discount,
            net,
            r.paid_amount,
            balance,
            csv_escape(&r.status),
        );
    }
    GeneratedErpExport {
        format: "zoho_csv",
        filename: "medbrains-zoho-books.csv".to_string(),
        mime_type: "text/csv;charset=utf-8",
        content: csv,
        total_debit,
        total_credit,
    }
}

/// Builds a balanced SAP FI double-entry journal CSV (`S` = Debit, `H` = Credit).
pub(crate) fn build_sap_csv(rows: &[ErpInvoiceRow]) -> GeneratedErpExport {
    let mut csv = String::from("BLDAT,BUDAT,XBLNR,HKONT,SHKZG,WRBTR,SGTXT\n");
    let mut total_debit = Decimal::ZERO;
    let mut total_credit = Decimal::ZERO;

    for r in rows {
        let tax_sum = r.cgst_amount + r.sgst_amount + r.igst_amount + r.cess_amount;
        let gross = r.subtotal + tax_sum;
        let discount = r.discount_amount.max(Decimal::ZERO).min(gross);
        let net = (gross - discount).max(Decimal::ZERO);
        total_debit += net + discount;
        total_credit += gross;
        let dt = r.issued_date.format("%Y%m%d");
        let inv = csv_escape(&r.invoice_number);
        let party = csv_escape(&r.party_name);
        if !net.is_zero() {
            let _ = writeln!(csv, "{dt},{dt},{inv},120000,S,{net},{party}");
        }
        if !discount.is_zero() {
            let _ = writeln!(csv, "{dt},{dt},{inv},490000,S,{discount},Discount {inv}");
        }
        if !r.subtotal.is_zero() {
            let _ = writeln!(
                csv,
                "{dt},{dt},{inv},400000,H,{},Hospital Revenue",
                r.subtotal
            );
        }
        if !tax_sum.is_zero() {
            let _ = writeln!(csv, "{dt},{dt},{inv},210000,H,{tax_sum},Output GST");
        }
    }
    GeneratedErpExport {
        format: "sap_csv",
        filename: "medbrains-sap-fi.csv".to_string(),
        mime_type: "text/csv;charset=utf-8",
        content: csv,
        total_debit,
        total_credit,
    }
}

/// Generates and logs a real ERP accounting batch in `erp_export_log`.
pub(crate) async fn run_erp_export_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    exported_by: Uuid,
    target_system: &str,
    export_type: &str,
    date_from: Option<NaiveDate>,
    date_to: Option<NaiveDate>,
) -> Result<ErpExportLog, AppError> {
    let rows = sqlx::query_as::<_, ErpInvoiceRow>(
        "SELECT i.id, i.invoice_number, \
                COALESCE(i.issued_at::date, i.created_at::date) AS issued_date, \
                COALESCE(NULLIF(TRIM(p.first_name || ' ' || COALESCE(p.last_name, '')), ''), 'Walk-in Patient') AS party_name, \
                i.subtotal, i.cgst_amount, i.sgst_amount, i.igst_amount, i.cess_amount, \
                i.discount_amount, i.paid_amount, i.status::text AS status \
         FROM invoices i \
         LEFT JOIN patients p ON p.id = i.patient_id AND p.tenant_id = i.tenant_id \
         WHERE i.tenant_id = $1 AND i.deleted_at IS NULL \
           AND i.status IN ('issued', 'partially_paid', 'paid') \
           AND ($2::date IS NULL OR COALESCE(i.issued_at::date, i.created_at::date) >= $2) \
           AND ($3::date IS NULL OR COALESCE(i.issued_at::date, i.created_at::date) <= $3) \
         ORDER BY i.issued_at ASC NULLS LAST, i.invoice_number ASC LIMIT 5000",
    )
    .bind(tenant_id)
    .bind(date_from)
    .bind(date_to)
    .fetch_all(&mut **tx)
    .await?;

    let prior_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM erp_export_log \
         WHERE tenant_id = $1 AND deleted_at IS NULL AND status = 'exported' \
           AND target_system = $2 AND export_type = $3 \
           AND date_from IS NOT DISTINCT FROM $4 AND date_to IS NOT DISTINCT FROM $5",
    )
    .bind(tenant_id)
    .bind(target_system)
    .bind(export_type)
    .bind(date_from)
    .bind(date_to)
    .fetch_one(&mut **tx)
    .await?;

    let generated = match target_system.to_ascii_lowercase().as_str() {
        "zoho" | "zoho_books" => build_zoho_csv(&rows),
        "sap" | "sap_fi" => build_sap_csv(&rows),
        _ => build_tally_xml(&rows),
    };
    let balanced = generated.total_debit == generated.total_credit;
    let invoice_ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    let payload = serde_json::json!({
        "target": target_system,
        "type": export_type,
        "format": generated.format,
        "filename": generated.filename,
        "mime_type": generated.mime_type,
        "content": generated.content,
        "voucher_count": rows.len(),
        "total_debit": generated.total_debit.to_string(),
        "total_credit": generated.total_credit.to_string(),
        "balanced": balanced,
        "duplicate_warning": prior_count > 0,
        "date_from": date_from,
        "date_to": date_to,
    });

    let row = sqlx::query_as::<_, ErpExportLog>(
        "INSERT INTO erp_export_log \
         (tenant_id, target_system, export_type, record_ids, date_from, date_to, \
          status, payload, exported_by) \
         VALUES ($1, $2, $3, $4, $5, $6, 'exported'::erp_export_status, $7, $8) \
         RETURNING *",
    )
    .bind(tenant_id)
    .bind(target_system)
    .bind(export_type)
    .bind(&invoice_ids)
    .bind(date_from)
    .bind(date_to)
    .bind(&payload)
    .bind(exported_by)
    .fetch_one(&mut **tx)
    .await?;
    Ok(row)
}

#[cfg(test)]
mod tests {
    use super::{ErpInvoiceRow, build_sap_csv, build_tally_xml, build_zoho_csv};
    use chrono::NaiveDate;
    use rust_decimal::Decimal;
    use std::str::FromStr;
    use uuid::Uuid;

    /// Helper to build a decimal literal in ERP export tests.
    fn dec(v: &str) -> Decimal {
        Decimal::from_str(v).unwrap_or(Decimal::ZERO)
    }

    /// Builds a sample hospital invoice row with GST, discount, and XML-sensitive party name.
    fn sample_row() -> ErpInvoiceRow {
        ErpInvoiceRow {
            id: Uuid::nil(),
            invoice_number: "INV-2026-0042".into(),
            issued_date: NaiveDate::from_ymd_opt(2026, 12, 10).unwrap_or_default(),
            party_name: "R & K <Patient>".into(),
            subtotal: dec("1000.00"),
            cgst_amount: dec("90.00"),
            sgst_amount: dec("90.00"),
            igst_amount: dec("0.00"),
            cess_amount: dec("0.00"),
            discount_amount: dec("100.00"),
            paid_amount: dec("1080.00"),
            status: "paid".into(),
        }
    }

    /// TallyPrime XML escapes XML entities and balances total debit == total credit.
    #[test]
    fn tally_xml_is_escaped_and_balanced() {
        let out = build_tally_xml(&[sample_row()]);
        assert_eq!(out.format, "tally_xml");
        assert_eq!(out.total_debit, out.total_credit);
        assert_eq!(out.total_debit, dec("1180.00"));
        assert!(out.content.contains("R &amp; K &lt;Patient&gt;"));
        assert!(
            out.content
                .contains("<VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>")
        );
        assert!(out.content.contains("<LEDGERNAME>Output CGST</LEDGERNAME>"));
        assert!(
            out.content
                .contains("<LEDGERNAME>Discount Allowed</LEDGERNAME>")
        );
    }

    /// Zoho Books and SAP FI exports maintain exact debit-credit parity and CSV safety.
    #[test]
    fn zoho_and_sap_csv_exports_are_balanced() {
        let mut row = sample_row();
        row.party_name = "=CMD(\"bad\")".into();
        let zoho = build_zoho_csv(&[row]);
        assert_eq!(zoho.total_debit, zoho.total_credit);
        assert!(zoho.content.contains("'=CMD("));

        let sap = build_sap_csv(&[sample_row()]);
        assert_eq!(sap.total_debit, sap.total_credit);
        assert!(sap.content.contains(",120000,S,1080.00,"));
        assert!(sap.content.contains(",400000,H,1000.00,"));
        assert!(sap.content.contains(",210000,H,180.00,"));
    }
}
