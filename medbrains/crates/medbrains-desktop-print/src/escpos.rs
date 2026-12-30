//! Pure-Rust ESC/POS thermal receipt and OPD token builder (58 mm and 80 mm).
use crate::types::PaperFormat;
use std::iter::repeat_n;
/// Horizontal text alignment for ESC/POS thermal printers (`ESC a 0/1/2`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Alignment {
    Left = 0,
    Center = 1,
    Right = 2,
}
/// Fluent builder for ESC/POS streams on 58 mm (32-col) or 80 mm (48-col) rolls.
#[derive(Debug, Clone)]
pub struct EscPosBuilder(Vec<u8>, usize);
impl EscPosBuilder {
    /// Creates an initialized (`ESC @`) builder (48 cols 80 mm, 32 cols 58 mm).
    pub fn new(format: PaperFormat) -> Self {
        let cols = 48 - usize::from(format == PaperFormat::Thermal58mm) * 16;
        Self(b"\x1b@".to_vec(), cols)
    }
    /// Sets text alignment (`ESC a n`).
    pub fn align(&mut self, a: Alignment) -> &mut Self {
        self.0.extend([0x1B, b'a', a as u8]);
        self
    }
    /// Toggles bold emphasis (`ESC E 1/0`).
    pub fn bold(&mut self, on: bool) -> &mut Self {
        self.0.extend([0x1B, b'E', u8::from(on)]);
        self
    }
    /// Toggles double-width and double-height mode (`GS ! 0x11` / `0x00`).
    pub fn double_size(&mut self, on: bool) -> &mut Self {
        self.0.extend([0x1D, b'!', u8::from(on) * 0x11]);
        self
    }
    /// Appends a dashed horizontal rule spanning the roll width.
    pub fn rule(&mut self) -> &mut Self {
        self.0.extend(repeat_n(b'-', self.1).chain(*b"\n"));
        self
    }
    /// Appends text wrapped safely to the configured column width.
    pub fn line(&mut self, text: &str) -> &mut Self {
        for row in wrap_text(text, self.1) {
            self.0.extend(row.bytes().chain(*b"\n"));
        }
        self
    }
    /// Appends a key/value row, padding short pairs or wrapping long pairs safely.
    pub fn kv(&mut self, k: &str, v: &str) -> &mut Self {
        let (kl, vl) = (k.chars().count(), v.chars().count());
        if kl + 1 + vl > self.1 {
            return self.line(&format!("{k}: {v}"));
        }
        let gap = repeat_n(b' ', self.1 - kl - vl);
        self.0.extend(k.bytes().chain(gap).chain(v.bytes()));
        self.0.push(b'\n');
        self
    }
    /// Appends an Epson ESC/POS QR code (`GS ( k`), capped at 512 bytes.
    pub fn qr_code(&mut self, data: &str) -> &mut Self {
        let b = &data.as_bytes()[..data.len().min(512)];
        if !b.is_empty() {
            let n = b.len() + 3;
            let pre = b"\x1d(k\x04\x001A2\x00\x1d(k\x03\x001C\x05\x1d(k\x03\x001E1";
            let hdr = [0x1D, b'(', b'k', n as u8, (n >> 8) as u8, b'1', b'P', b'0'];
            self.0.extend(pre.iter().chain(&hdr).chain(b));
            self.0.extend(b"\x1d(k\x03\x001Q0\n");
        }
        self
    }
    /// Appends a partial cut command (`GS V 66 0`).
    pub fn partial_cut(&mut self) -> &mut Self {
        self.0.extend([0x1D, b'V', 66, 0]);
        self
    }
    /// Consumes the builder and returns the encoded ESC/POS bytes.
    pub fn finish(self) -> Vec<u8> {
        self.0
    }
}
/// Wraps text to fit within `width` columns, hard-splitting words wider than `width`.
pub fn wrap_text(text: &str, width: usize) -> Vec<String> {
    let (w, mut out, mut cur) = (width.max(1), Vec::new(), String::new());
    for word in text.split_whitespace() {
        for ch in word.chars().collect::<Vec<_>>().chunks(w) {
            let n = cur.chars().count();
            if n > 0 && n + 1 + ch.len() <= w {
                cur.push(' ');
            } else if n > 0 {
                out.push(std::mem::take(&mut cur));
            }
            cur.extend(ch);
        }
    }
    if !cur.is_empty() || out.is_empty() {
        out.push(cur);
    }
    out
}
/// Renders an 80 mm ESC/POS OPD queue token ticket with header, fields, QR, and cut.
pub fn render_opd_token_ticket(
    hospital: &str,
    department: &str,
    token_no: &str,
    patient_name: &str,
    uhid: &str,
    issued_at: &str,
) -> Vec<u8> {
    let mut b = EscPosBuilder::new(PaperFormat::Thermal80mm);
    b.align(Alignment::Center).bold(true).line(hospital);
    b.bold(false).line(department).rule().bold(true);
    b.double_size(true).line(token_no).double_size(false);
    b.bold(false).rule().align(Alignment::Left);
    b.kv("Patient", patient_name).kv("UHID", uhid);
    b.kv("Issued", issued_at).rule();
    b.align(Alignment::Center).qr_code(uhid).partial_cut();
    b.finish()
}
