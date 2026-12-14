#![cfg(test)]

use crate::escpos::{Alignment, EscPosBuilder, render_opd_token_ticket, wrap_text};
use crate::spooler::{MAX_COPIES, PrintSpooler, TempPrintFile, parse_lpstat_output, validate_job};
use crate::types::{PaperFormat, PrintError, PrintJob, PrintPayload, PrinterInfo};
use std::fs;
use std::sync::Mutex;

/// In-memory mock spooler for testing job validation, discovery, and submission flow.
struct MockSpooler {
    printers: Vec<PrinterInfo>,
    submitted: Mutex<Vec<PrintJob>>,
    fail_no_printer: bool,
}

impl PrintSpooler for MockSpooler {
    fn list_printers(&self) -> Result<Vec<PrinterInfo>, PrintError> {
        Ok(self.printers.clone())
    }

    fn submit(&self, job: &PrintJob) -> Result<(), PrintError> {
        validate_job(job)?;
        if self.fail_no_printer {
            return Err(PrintError::NoPrinter);
        }
        if let Ok(mut guard) = self.submitted.lock() {
            guard.push(job.clone());
        }
        Ok(())
    }
}

/// Builds a baseline OPD thermal print job for unit tests.
fn sample_job(copies: u8, payload: PrintPayload) -> PrintJob {
    PrintJob {
        title: "OPD Token A-042".to_owned(),
        format: PaperFormat::Thermal80mm,
        copies,
        printer_name: Some("Thermal_Counter_1".to_owned()),
        payload,
    }
}

/// Returns `true` when `haystack` contains the contiguous byte slice `needle`.
fn contains_seq(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|w| w == needle)
}

#[test]
fn opd_token_ticket_contains_init_fields_qr_and_cut() {
    let bytes = render_opd_token_ticket(
        "MedBrains General Hospital",
        "Cardiology OPD",
        "A-042",
        "Asha Verma",
        "UHID-2026-00912",
        "2026-12-14 09:30",
    );
    assert!(bytes.starts_with(b"\x1b@"));
    assert!(bytes.ends_with(b"\x1dV\x42\x00"));
    assert!(contains_seq(&bytes, b"\x1ba\x01"));
    assert!(contains_seq(&bytes, b"\x1bE\x01"));
    assert!(contains_seq(&bytes, b"\x1d!\x11"));
    assert!(contains_seq(&bytes, b"\x1d!\x00"));
    assert!(contains_seq(&bytes, b"MedBrains General Hospital"));
    assert!(contains_seq(&bytes, b"Cardiology OPD"));
    assert!(contains_seq(&bytes, b"A-042"));
    assert!(contains_seq(&bytes, b"Asha Verma"));
    assert!(contains_seq(&bytes, b"UHID-2026-00912"));
    assert!(contains_seq(&bytes, b"2026-12-14 09:30"));
    assert!(contains_seq(&bytes, b"\x1d(k"));
}

#[test]
fn thermal_58mm_and_80mm_line_wrapping_respects_column_width() {
    let long = "Department of Paediatric Cardiology and Interventional Care Unit";
    let w58 = wrap_text(long, 32);
    let w80 = wrap_text(long, 48);
    assert!(w58.len() > w80.len());
    assert!(w58.iter().all(|line| line.chars().count() <= 32));
    assert!(w80.iter().all(|line| line.chars().count() <= 48));

    let single_overlong = "ABCDEFGHIJ0123456789KLMNOPQRSTUVXYZ999";
    let hard_wrapped = wrap_text(single_overlong, 16);
    assert_eq!(hard_wrapped.len(), 3);
    assert!(hard_wrapped.iter().all(|line| line.chars().count() <= 16));
    assert_eq!(wrap_text("", 32), vec![String::new()]);
    assert_eq!(wrap_text("   ", 0), vec![String::new()]);
}

#[test]
fn escpos_builder_58mm_vs_80mm_rules_kv_and_qr_limits() {
    let mut b80 = EscPosBuilder::new(PaperFormat::Thermal80mm);
    b80.rule().kv("Token", "A-042");
    let s80 = String::from_utf8_lossy(&b80.finish()).into_owned();
    assert!(s80.contains(&"-".repeat(48)));
    assert!(s80.contains("Token"));
    assert!(s80.contains("A-042"));

    let mut b58 = EscPosBuilder::new(PaperFormat::Thermal58mm);
    b58.align(Alignment::Right)
        .rule()
        .kv("PrescriptionReferenceNumber", "RX-9988776655");
    let raw58 = b58.finish();
    let s58 = String::from_utf8_lossy(&raw58).into_owned();
    assert!(contains_seq(&raw58, b"\x1ba\x02"));
    assert!(s58.contains(&"-".repeat(32)));
    assert!(s58.contains("RX-9988776655"));

    let mut empty_qr = EscPosBuilder::new(PaperFormat::Thermal80mm);
    empty_qr.qr_code("");
    assert_eq!(empty_qr.finish(), b"\x1b@");

    let oversized = "X".repeat(900);
    let mut capped_qr = EscPosBuilder::new(PaperFormat::Thermal80mm);
    capped_qr.qr_code(&oversized);
    let qr_bytes = capped_qr.finish();
    assert!(contains_seq(&qr_bytes, b"\x1d(k"));
    assert!(qr_bytes.len() < 600);
}

#[test]
fn validate_job_rejects_copies_out_of_range() {
    let ok = PrintPayload::PlainText("OPD Summary".to_owned());
    let zero = sample_job(0, ok.clone());
    let too_many = sample_job(MAX_COPIES + 1, ok.clone());
    assert!(matches!(
        validate_job(&zero),
        Err(PrintError::InvalidJob(_))
    ));
    assert!(matches!(
        validate_job(&too_many),
        Err(PrintError::InvalidJob(_))
    ));
    assert!(validate_job(&sample_job(1, ok.clone())).is_ok());
    assert!(validate_job(&sample_job(MAX_COPIES, ok)).is_ok());
}

#[test]
fn validate_job_rejects_empty_payloads_for_every_variant() {
    let empty_pdf = sample_job(1, PrintPayload::PdfBytes(Vec::new()));
    let empty_txt = sample_job(1, PrintPayload::PlainText(String::new()));
    let empty_raw = sample_job(1, PrintPayload::EscPosRaw(Vec::new()));
    assert!(matches!(
        validate_job(&empty_pdf),
        Err(PrintError::InvalidJob(_))
    ));
    assert!(matches!(
        validate_job(&empty_txt),
        Err(PrintError::InvalidJob(_))
    ));
    assert!(matches!(
        validate_job(&empty_raw),
        Err(PrintError::InvalidJob(_))
    ));
}

#[test]
fn validate_job_rejects_unsafe_printer_names() {
    let ok = PrintPayload::PdfBytes(b"%PDF-1.4".to_vec());
    let bad_names = [
        "",
        "   ",
        "-o",
        "-dEvilQueue",
        "Printer\nInjected",
        "Printer\x00Null",
    ];
    for name in bad_names {
        let mut job = sample_job(1, ok.clone());
        job.printer_name = Some(name.to_owned());
        assert!(matches!(validate_job(&job), Err(PrintError::InvalidJob(_))));
    }
    let mut too_long = sample_job(1, ok.clone());
    too_long.printer_name = Some("P".repeat(257));
    assert!(matches!(
        validate_job(&too_long),
        Err(PrintError::InvalidJob(_))
    ));
    let mut default_printer = sample_job(1, ok);
    default_printer.printer_name = None;
    assert!(validate_job(&default_printer).is_ok());
}

#[test]
fn lpstat_parser_handles_default_multiple_duplicates_and_empty() {
    let multi = "\
printer Reception_Thermal is idle.  enabled since Mon 14 Dec 2026
printer Lab_LaserJet is idle.  enabled since Mon 14 Dec 2026
printer Reception_Thermal is idle.  enabled since Mon 14 Dec 2026
system default destination: Reception_Thermal
";
    let parsed = parse_lpstat_output(multi);
    assert_eq!(parsed.len(), 2);
    assert_eq!(
        parsed[0],
        PrinterInfo {
            name: "Reception_Thermal".to_owned(),
            is_default: true,
        }
    );
    assert_eq!(
        parsed[1],
        PrinterInfo {
            name: "Lab_LaserJet".to_owned(),
            is_default: false,
        }
    );

    let no_default = "printer Pharmacy_Roll is idle.\nsystem default destination:\n";
    let single = parse_lpstat_output(no_default);
    assert_eq!(single.len(), 1);
    assert!(!single[0].is_default);

    assert_eq!(parse_lpstat_output(""), Vec::new());
    assert_eq!(parse_lpstat_output("   \n\n"), Vec::new());
}

#[test]
fn temp_print_file_writes_exact_bytes_extensions_and_cleans_up_on_drop() -> Result<(), PrintError> {
    let cases = [
        (PrintPayload::PdfBytes(b"%PDF-1.7\n".to_vec()), ".pdf"),
        (PrintPayload::PlainText("Rx Line 1\n".to_owned()), ".txt"),
        (
            PrintPayload::EscPosRaw(b"\x1b@\x1dV\x42\x00".to_vec()),
            ".bin",
        ),
    ];
    for (payload, expected_suffix) in cases {
        let expected_bytes: Vec<u8> = match &payload {
            PrintPayload::PdfBytes(b) | PrintPayload::EscPosRaw(b) => b.clone(),
            PrintPayload::PlainText(s) => s.as_bytes().to_vec(),
        };
        let leaked_path = {
            let temp = TempPrintFile::create(&payload)?;
            let path = temp.0.path().to_path_buf();
            assert!(path.exists());
            assert!(path.to_string_lossy().ends_with(expected_suffix));
            let on_disk = fs::read(&path)?;
            assert_eq!(on_disk, expected_bytes);
            path
        };
        assert!(!leaked_path.exists());
    }
    Ok(())
}

#[test]
fn mock_spooler_lists_printers_submits_jobs_and_propagates_errors() -> Result<(), PrintError> {
    let mock = MockSpooler {
        printers: vec![
            PrinterInfo {
                name: "Thermal_Counter_1".to_owned(),
                is_default: true,
            },
            PrinterInfo {
                name: "OPD_A4_Laser".to_owned(),
                is_default: false,
            },
        ],
        submitted: Mutex::new(Vec::new()),
        fail_no_printer: false,
    };
    let printers = mock.list_printers()?;
    assert_eq!(printers.len(), 2);
    assert!(printers[0].is_default);

    let token_bytes = render_opd_token_ticket(
        "MedBrains Clinic",
        "General Medicine",
        "B-108",
        "Rohan Das",
        "UHID-2026-01440",
        "2026-12-14 10:15",
    );
    let job = sample_job(2, PrintPayload::EscPosRaw(token_bytes));
    mock.submit(&job)?;
    assert_eq!(mock.submitted.lock().map_or(0, |g| g.len()), 1);

    let offline_spooler = MockSpooler {
        printers: Vec::new(),
        submitted: Mutex::new(Vec::new()),
        fail_no_printer: true,
    };
    assert!(matches!(
        offline_spooler.submit(&job),
        Err(PrintError::NoPrinter)
    ));
    Ok(())
}

#[test]
fn paper_format_variants_and_error_display_messages_are_clear() {
    let formats = [
        PaperFormat::A4,
        PaperFormat::A5,
        PaperFormat::Thermal80mm,
        PaperFormat::Thermal58mm,
        PaperFormat::BarcodeLabel,
    ];
    assert_eq!(formats.len(), 5);
    assert_eq!(
        PrintError::NoPrinter.to_string(),
        "no configured printer available"
    );
    assert!(
        PrintError::CommandFailed("offline".into())
            .to_string()
            .contains("offline")
    );
    assert!(
        PrintError::InvalidJob("bad copies".into())
            .to_string()
            .contains("bad copies")
    );
}

#[test]
fn os_spooler_rejects_invalid_job_before_spawning_process() {
    let spooler = crate::OsPrintSpooler;
    let empty = sample_job(0, PrintPayload::PlainText(String::new()));
    assert!(matches!(
        spooler.submit(&empty),
        Err(PrintError::InvalidJob(_))
    ));
}
