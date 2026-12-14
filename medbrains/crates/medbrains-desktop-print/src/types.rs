//! Core print job, paper format, printer metadata, and error types.
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Errors returned while discovering printers, validating jobs, or spooling output.
#[derive(Debug, Error)]
pub enum PrintError {
    #[error("no configured printer available")]
    NoPrinter,
    #[error("print command failed: {0}")]
    CommandFailed(String),
    #[error("print I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid print job: {0}")]
    InvalidJob(String),
}
/// Supported sheet, thermal roll, and barcode label media formats.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PaperFormat {
    A4,
    A5,
    Thermal80mm,
    Thermal58mm,
    BarcodeLabel,
}
/// Printable document payload sent to an OS or thermal printer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum PrintPayload {
    PdfBytes(Vec<u8>),
    PlainText(String),
    EscPosRaw(Vec<u8>),
}
/// Print request submitted to a native OS or thermal printer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrintJob {
    pub title: String,
    pub format: PaperFormat,
    pub copies: u8,
    pub printer_name: Option<String>,
    pub payload: PrintPayload,
}
/// Installed OS printer descriptor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
}
