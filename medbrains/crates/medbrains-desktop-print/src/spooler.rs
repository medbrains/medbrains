//! Cross-platform OS print spooler (macOS/Linux CUPS and Windows PowerShell).
use crate::types::{PrintError, PrintJob, PrintPayload, PrinterInfo};
use std::{io::Write, process::Command};
/// Upper bound on copies per single print submission.
pub const MAX_COPIES: u8 = 20;
/// Native OS printer discovery and job submission interface.
pub trait PrintSpooler: Send + Sync {
    /// Lists printers configured on the local host.
    fn list_printers(&self) -> Result<Vec<PrinterInfo>, PrintError>;
    /// Validates and submits a print job to the local OS spooler.
    fn submit(&self, job: &PrintJob) -> Result<(), PrintError>;
}
/// Returns raw payload bytes and temporary file suffix.
fn raw_payload(p: &PrintPayload) -> (&[u8], &'static str) {
    match p {
        PrintPayload::PdfBytes(b) => (b, ".pdf"),
        PrintPayload::PlainText(s) => (s.as_bytes(), ".txt"),
        PrintPayload::EscPosRaw(b) => (b, ".bin"),
    }
}
/// Validates copy bounds (`1..=20`), non-empty payload, and safe printer queue name.
pub fn validate_job(job: &PrintJob) -> Result<(), PrintError> {
    let bad_p = job.printer_name.as_deref().map(str::trim).is_some_and(|t| {
        t.is_empty() || t.len() > 256 || t.starts_with('-') || t.chars().any(char::is_control)
    });
    if !(1..=MAX_COPIES).contains(&job.copies) || raw_payload(&job.payload).0.is_empty() || bad_p {
        return Err(PrintError::InvalidJob("invalid job".into()));
    }
    Ok(())
}
/// RAII temporary spool file created in `std::env::temp_dir()` and deleted on drop.
#[derive(Debug)]
pub(crate) struct TempPrintFile(pub(crate) tempfile::NamedTempFile);
impl TempPrintFile {
    /// Creates an owner-only temporary file holding `payload` bytes.
    pub(crate) fn create(payload: &PrintPayload) -> Result<Self, PrintError> {
        let (bytes, ext) = raw_payload(payload);
        let mut f = tempfile::Builder::new().suffix(ext).tempfile()?;
        f.write_all(bytes)?;
        Ok(Self(f))
    }
}
/// Parses `lpstat -p -d` stdout into [`PrinterInfo`] entries.
pub fn parse_lpstat_output(output: &str) -> Vec<PrinterInfo> {
    let (mut def, mut list): (Option<&str>, Vec<PrinterInfo>) = (None, Vec::new());
    for l in output.lines().map(str::trim) {
        if let Some(n) = l
            .strip_prefix("printer ")
            .and_then(|r| r.split_whitespace().next())
        {
            if !list.iter().any(|p| p.name == n) {
                let (name, is_default) = (n.into(), false);
                list.push(PrinterInfo { name, is_default });
            }
        } else if let Some(r) = l.strip_prefix("system default destination:") {
            def = Some(r.trim()).filter(|s| !s.is_empty());
        }
    }
    for p in &mut list {
        p.is_default = def == Some(p.name.as_str());
    }
    list
}
/// Native OS print spooler using CUPS (`lpstat`/`lp`) on Unix and PowerShell on Windows.
#[derive(Debug, Default, Clone, Copy)]
pub struct OsPrintSpooler;
impl PrintSpooler for OsPrintSpooler {
    #[cfg(not(target_os = "windows"))]
    fn list_printers(&self) -> Result<Vec<PrinterInfo>, PrintError> {
        let out = Command::new("lpstat").args(["-p", "-d"]).output()?;
        let list = parse_lpstat_output(&String::from_utf8_lossy(&out.stdout));
        let err = String::from_utf8_lossy(&out.stderr);
        if !out.status.success() && list.is_empty() && !err.to_ascii_lowercase().contains("no dest")
        {
            return Err(PrintError::CommandFailed(err.trim().into()));
        }
        Ok(list)
    }
    #[cfg(target_os = "windows")]
    fn list_printers(&self) -> Result<Vec<PrinterInfo>, PrintError> {
        let ps = "Get-Printer|ForEach-Object{\"$($_.Name)`t$($_.Default)\"}";
        let mut cmd = Command::new("powershell");
        let out = cmd.args(["-NoProfile", "-Command", ps]).output()?;
        let err = String::from_utf8_lossy(&out.stderr);
        if !out.status.success() {
            return Err(PrintError::CommandFailed(err.trim().into()));
        }
        let mut list = Vec::new();
        let stdout = String::from_utf8_lossy(&out.stdout);
        for (n, f) in stdout.lines().filter_map(|l| l.split_once('\t')) {
            let (name, is_default) = (n.trim().into(), f.trim().eq_ignore_ascii_case("true"));
            if !n.trim().is_empty() {
                list.push(PrinterInfo { name, is_default });
            }
        }
        Ok(list)
    }
    fn submit(&self, job: &PrintJob) -> Result<(), PrintError> {
        validate_job(job)?;
        let temp = TempPrintFile::create(&job.payload)?;
        #[cfg(not(target_os = "windows"))]
        let out = {
            let mut cmd = Command::new("lp");
            cmd.args(["-n", &job.copies.to_string()]);
            if let Some(n) = &job.printer_name {
                cmd.args(["-d", n.trim()]);
            }
            if matches!(job.payload, PrintPayload::EscPosRaw(_)) {
                cmd.args(["-o", "raw"]);
            }
            cmd.arg("--").arg(temp.0.path()).output()?
        };
        #[cfg(target_os = "windows")]
        let out = Command::new("powershell")
            .args(["-NoProfile", "-Command", "$c=[int]$env:MB_C;$p=$env:MB_P;for($i=0;$i -lt $c;$i++){if($p){Get-Content -Raw -LiteralPath $env:MB_F|Out-Printer -Name $p}else{Get-Content -Raw -LiteralPath $env:MB_F|Out-Printer}}"])
            .env("MB_F", temp.0.path())
            .env("MB_C", job.copies.to_string())
            .env("MB_P", job.printer_name.as_deref().unwrap_or(""))
            .output()?;
        if out.status.success() {
            return Ok(());
        }
        let err = String::from_utf8_lossy(&out.stderr);
        let low = err.to_ascii_lowercase();
        if low.contains("no default destination") || low.contains("does not exist") {
            return Err(PrintError::NoPrinter);
        }
        Err(PrintError::CommandFailed(err.trim().into()))
    }
}
