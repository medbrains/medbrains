//! Golden output for one printed document per brick that supplies the
//! renderer's data (billing, specialty, clinical notes): the HTML a template
//! renders from its sample context, pinned by SHA-256, so a change to how the
//! renderer prints them shows up here
//! (docs/decisions/2026-12-01-documents-render-without-bricks.md).

#![allow(clippy::expect_used)]

use sha2::{Digest, Sha256};

/// The SHA-256 of `code`'s HTML rendered from its sample context.
fn rendered_hash(code: &str) -> String {
    let template = medbrains_print::templates::find_template(code).expect("template");
    let context: serde_json::Value =
        serde_json::from_str(template.sample_context).expect("sample context");
    let html = medbrains_print::engine::render_html(template.html, &context).expect("render");
    hex::encode(Sha256::digest(html.as_bytes()))
}

#[test]
fn the_brick_documents_print_as_they_did() {
    let codes = [
        "payer_split_insurer",
        "spectacle_prescription",
        "clinical_notes",
    ];
    let hashes: Vec<String> = codes.iter().map(|code| rendered_hash(code)).collect();
    let golden = [
        "90d67e91e7aa48dad44754689b86cdd779b56174748b1bbb76aad8445eaa2dfb",
        "cfaeadbd785cc390fe69900817056db78dae1931252db25332a4fe39c19292b3",
        "3b2798120092ce1d43c65a388e1b80ba648b80538a8bc40edd592be07e13a1b8",
    ];
    assert_eq!(hashes, golden, "{codes:?}");
}
