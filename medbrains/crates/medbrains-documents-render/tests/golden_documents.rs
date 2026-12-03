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
        "e810b5d057e4c8b7180a971301c6223fb1e30c4ad62fa0616e8818befbe46420",
        "ec8f807c61fba29a92fd8380be1ffc50bce37d3f6c542bae1515d2e08ba7f1f9",
        "f4a8e01e2232621caa44632e8be933e91ce8c4a1dae27f1407f0514d3bdf6c94",
    ];
    assert_eq!(hashes, golden, "{codes:?}");
}
