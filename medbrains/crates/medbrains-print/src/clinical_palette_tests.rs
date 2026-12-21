#![cfg(test)]

use super::clinical_palette::{
    iso_6710_tube_spec, lab_flag_print_spec, news2_band_print_spec, parse_numeric_range,
    rads_category_print_spec, render_lab_range_bar_svg,
};
use super::engine::render_html;
use super::templates::find_template;

#[test]
fn lab_flags_pair_distinct_high_and_low_ink_with_monochrome_symbols() {
    let high = lab_flag_print_spec("HIGH");
    let low = lab_flag_print_spec("low");
    let crit = lab_flag_print_spec("critical_high");
    let norm = lab_flag_print_spec("normal");
    assert_eq!((high.ink, high.symbol), ("#B42828", "H"));
    assert_eq!((low.ink, low.symbol), ("#1E63B8", "L"));
    assert_eq!((crit.ink, crit.symbol), ("#C8102E", "CRIT H"));
    assert_eq!((norm.ink, norm.symbol), ("#111827", ""));
    assert_eq!(lab_flag_print_spec("borderline").symbol, "*");
    assert_eq!(lab_flag_print_spec("critical_low").symbol, "CRIT L");
}

#[test]
fn news2_rads_and_iso_tubes_cover_every_tier() {
    assert_eq!(news2_band_print_spec(0).fill, "#FFFFFF");
    assert_eq!(news2_band_print_spec(1).fill, "#FEF9C3");
    assert_eq!(news2_band_print_spec(2).fill, "#FFEDD5");
    assert_eq!(news2_band_print_spec(3).fill, "#FEE2E2");

    assert_eq!(rads_category_print_spec(0).symbol, "CAT 0");
    assert_eq!(rads_category_print_spec(2).ink, "#166534");
    assert_eq!(rads_category_print_spec(3).ink, "#92400E");
    assert_eq!(rads_category_print_spec(4).ink, "#9A3412");
    assert_eq!(rads_category_print_spec(5).border, "#C8102E");

    assert_eq!(
        iso_6710_tube_spec("EDTA").map(|s| s.border),
        Some("#7C3AED")
    );
    assert_eq!(iso_6710_tube_spec("sst").map(|s| s.symbol), Some("SST"));
    assert_eq!(iso_6710_tube_spec("plain").map(|s| s.symbol), Some("PLAIN"));
    assert_eq!(iso_6710_tube_spec("citrate").map(|s| s.symbol), Some("CIT"));
    assert_eq!(
        iso_6710_tube_spec("fluoride").map(|s| s.symbol),
        Some("NaF")
    );
    assert_eq!(iso_6710_tube_spec("heparin").map(|s| s.symbol), Some("HEP"));
    assert_eq!(iso_6710_tube_spec("unknown"), None);
}

#[test]
fn lab_range_bar_svg_plots_dot_and_rejects_invalid_bounds() {
    assert!(render_lab_range_bar_svg(4.0, 5.0, 5.0, "normal").is_none());
    assert!(render_lab_range_bar_svg(f64::NAN, 3.5, 5.0, "normal").is_none());
    let mid = render_lab_range_bar_svg(4.25, 3.5, 5.0, "normal");
    assert!(
        mid.as_deref()
            .is_some_and(|s| s.contains("cx='60'") && s.contains("#111827"))
    );
    let crit = render_lab_range_bar_svg(8.0, 3.5, 5.0, "critical_high");
    assert!(
        crit.as_deref()
            .is_some_and(|s| s.contains("cx='114'") && s.contains("#C8102E"))
    );
}

#[test]
fn lab_report_template_renders_range_bars_for_numeric_rows_and_skips_ambiguous_ranges() {
    assert_eq!(parse_numeric_range("70 - 110"), Some((70.0, 110.0)));
    assert_eq!(parse_numeric_range("3.5–5.1"), Some((3.5, 5.1)));
    assert_eq!(
        parse_numeric_range("Male : 60 - 165\nFemale : 40 - 140"),
        None
    );
    assert_eq!(parse_numeric_range("Reactive"), None);

    let tpl = find_template("lab_report").expect("lab_report template");
    let ctx: serde_json::Value =
        serde_json::from_str(tpl.sample_context).expect("lab_report sample context");
    let html = render_html(tpl.html, &ctx).expect("render lab report");
    assert_eq!(html.matches("aria-label='Reference range bar'").count(), 2);
    assert!(html.contains("#C8102E"));
}
