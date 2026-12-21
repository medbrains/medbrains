//! Printable clinical chart & report color palette shared across PDF/HTML templates.
//!
//! Mirrors `@medbrains/design-system` (`clinicalPrintPalette.ts`) so Web charts and
//! Gotenberg/Chromium PDF reports render identical NABL/CAP, ACR RADS, ISO 6710, and
//! NHS NEWS2 visual codes while remaining unambiguous on monochrome B&W laser printers.

/// One printable color specification pairing dark ink, pale fill, crisp border, and text symbol.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PrintColorSpec {
    /// Foreground text or marker hex color (`#RRGGBB`).
    pub ink: &'static str,
    /// Pale tint background hex color safe for photocopies.
    pub fill: &'static str,
    /// Border or line stroke hex color.
    pub border: &'static str,
    /// Mandatory text symbol so B&W prints never rely on color alone.
    pub symbol: &'static str,
}

/// Resolves a lab result flag (`normal`, `high`, `low`, `critical_high`, `critical_low`, `borderline`)
/// to its printable NABL/CAP color and symbol spec.
#[must_use]
pub fn lab_flag_print_spec(flag: &str) -> PrintColorSpec {
    match flag.trim().to_ascii_lowercase().as_str() {
        "borderline" | "abnormal" => PrintColorSpec {
            ink: "#92400E",
            fill: "#FEF3C7",
            border: "#D97706",
            symbol: "*",
        },
        "high" => PrintColorSpec {
            ink: "#B42828",
            fill: "#FEE2E2",
            border: "#B42828",
            symbol: "H",
        },
        "low" => PrintColorSpec {
            ink: "#1E63B8",
            fill: "#DBEAFE",
            border: "#1E63B8",
            symbol: "L",
        },
        "critical_high" => PrintColorSpec {
            ink: "#C8102E",
            fill: "#FDE8E8",
            border: "#C8102E",
            symbol: "CRIT H",
        },
        "critical_low" => PrintColorSpec {
            ink: "#C8102E",
            fill: "#FDE8E8",
            border: "#C8102E",
            symbol: "CRIT L",
        },
        _ => PrintColorSpec {
            ink: "#111827",
            fill: "#EAF7EE",
            border: "#166534",
            symbol: "",
        },
    }
}

/// Resolves a NEWS2 observation parameter score (`0..=3`) to the standard RCP/NHS band spec.
#[must_use]
pub const fn news2_band_print_spec(score: u8) -> PrintColorSpec {
    match score {
        0 => PrintColorSpec {
            ink: "#111827",
            fill: "#FFFFFF",
            border: "#CBD5E1",
            symbol: "0",
        },
        1 => PrintColorSpec {
            ink: "#854D0E",
            fill: "#FEF9C3",
            border: "#CA8A04",
            symbol: "1",
        },
        2 => PrintColorSpec {
            ink: "#9A3412",
            fill: "#FFEDD5",
            border: "#EA580C",
            symbol: "2",
        },
        _ => PrintColorSpec {
            ink: "#991B1B",
            fill: "#FEE2E2",
            border: "#C8102E",
            symbol: "3",
        },
    }
}

/// Resolves a BI-RADS / TI-RADS / LI-RADS / Lung-RADS category (`0..=6`) to its print spec.
#[must_use]
pub const fn rads_category_print_spec(category: u8) -> PrintColorSpec {
    match category {
        0 => PrintColorSpec {
            ink: "#334155",
            fill: "#F1F5F9",
            border: "#475569",
            symbol: "CAT 0",
        },
        1 => PrintColorSpec {
            ink: "#166534",
            fill: "#EAF7EE",
            border: "#166534",
            symbol: "CAT 1",
        },
        2 => PrintColorSpec {
            ink: "#166534",
            fill: "#EAF7EE",
            border: "#166534",
            symbol: "CAT 2",
        },
        3 => PrintColorSpec {
            ink: "#92400E",
            fill: "#FEF3C7",
            border: "#B45309",
            symbol: "CAT 3",
        },
        4 => PrintColorSpec {
            ink: "#9A3412",
            fill: "#FFEDD5",
            border: "#C2410C",
            symbol: "CAT 4",
        },
        5 => PrintColorSpec {
            ink: "#991B1B",
            fill: "#FEE2E2",
            border: "#C8102E",
            symbol: "CAT 5",
        },
        _ => PrintColorSpec {
            ink: "#991B1B",
            fill: "#FEE2E2",
            border: "#C8102E",
            symbol: "CAT 6",
        },
    }
}

/// Resolves an ISO 6710 specimen vacutainer tube code (`edta`, `sst`, `plain`, `citrate`, `fluoride`, `heparin`).
#[must_use]
pub fn iso_6710_tube_spec(code: &str) -> Option<PrintColorSpec> {
    match code.trim().to_ascii_lowercase().as_str() {
        "edta" | "lavender" => Some(PrintColorSpec {
            ink: "#5B21B6",
            fill: "#EDE9FE",
            border: "#7C3AED",
            symbol: "EDTA",
        }),
        "sst" | "gold" | "yellow" => Some(PrintColorSpec {
            ink: "#92400E",
            fill: "#FEF3C7",
            border: "#D97706",
            symbol: "SST",
        }),
        "plain" | "red" => Some(PrintColorSpec {
            ink: "#991B1B",
            fill: "#FEE2E2",
            border: "#DC2626",
            symbol: "PLAIN",
        }),
        "citrate" | "light_blue" => Some(PrintColorSpec {
            ink: "#075985",
            fill: "#E0F2FE",
            border: "#0284C7",
            symbol: "CIT",
        }),
        "fluoride" | "grey" | "gray" => Some(PrintColorSpec {
            ink: "#374151",
            fill: "#F3F4F6",
            border: "#4B5563",
            symbol: "NaF",
        }),
        "heparin" | "green" => Some(PrintColorSpec {
            ink: "#166534",
            fill: "#DCFCE7",
            border: "#15803D",
            symbol: "HEP",
        }),
        _ => None,
    }
}

/// Renders a compact B&W-safe inline SVG reference-range bar (`120x16`) for printable Lab PDFs.
///
/// The bar spans `[low - span*0.5, high + span*0.5]` with the normal zone highlighted in pale
/// green (`#EAF7EE`) bordered by dark tick marks so both color and monochrome prints clearly show
/// where `value` falls relative to `[low, high]`. Returns `None` if bounds are invalid (`high <= low`
/// or non-finite).
#[must_use]
pub fn render_lab_range_bar_svg(value: f64, low: f64, high: f64, flag: &str) -> Option<String> {
    if !value.is_finite() || !low.is_finite() || !high.is_finite() || high <= low {
        return None;
    }
    let span = high - low;
    let min_x = span.mul_add(-0.5, low);
    let total = span * 2.0;
    let ratio = ((value - min_x) / total).clamp(0.05, 0.95);
    let cx = (ratio * 120.0).round();
    let spec = lab_flag_print_spec(flag);
    Some(format!(
        "<svg xmlns='http://www.w3.org/2000/svg' width='120' height='16' viewBox='0 0 120 16' role='img' aria-label='Reference range bar'>\
         <rect x='0' y='5' width='120' height='6' rx='2' fill='#F3F4F6' stroke='#9CA3AF' stroke-width='0.75'/>\
         <rect x='30' y='5' width='60' height='6' fill='#EAF7EE' stroke='#166534' stroke-width='0.75'/>\
         <line x1='30' y1='3' x2='30' y2='13' stroke='#166534' stroke-width='1'/>\
         <line x1='90' y1='3' x2='90' y2='13' stroke='#166534' stroke-width='1'/>\
         <circle cx='{cx:.0}' cy='8' r='4' fill='{ink}' stroke='#FFFFFF' stroke-width='1'/>\
         </svg>",
        ink = spec.ink,
    ))
}
