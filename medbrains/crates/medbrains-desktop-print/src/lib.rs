//! Native OS print spooler and ESC/POS thermal bridge for `MedBrains` Desktop.
#![forbid(unsafe_code)]
pub mod escpos;
#[cfg(test)]
mod print_tests;
pub mod spooler;
pub mod types;
pub use escpos::{Alignment, EscPosBuilder, render_opd_token_ticket};
pub use spooler::{MAX_COPIES, OsPrintSpooler, PrintSpooler, validate_job};
pub use types::{PaperFormat, PrintError, PrintJob, PrintPayload, PrinterInfo};
