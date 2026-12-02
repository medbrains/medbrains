//! The printed documents whose data a brick owns, installed into the
//! renderer so `medbrains-documents-render` builds without billing, specialty
//! or clinical notes (docs/decisions/2026-12-01-documents-render-without-bricks.md).
//! Each builder is the brick's own, called as the renderer called it.

use std::sync::LazyLock;

#[cfg(feature = "billing")]
use medbrains_billing::{payer_split::Payer, payer_split_api::split_document_context};
use medbrains_documents_render::sources::{Pending, Source, Tx};
use medbrains_server_core::{middleware::auth::Claims, state::AppState};
use serde_json::Value;
use uuid::Uuid;

/// Every brick-owned template the renderer prints, of the bricks built in.
pub(super) static SOURCES: LazyLock<Vec<Source>> = LazyLock::new(|| {
    #[allow(
        unused_mut,
        reason = "a build with neither billing nor specialty adds none"
    )]
    let mut sources = vec![Source {
        template_code: "clinical_notes",
        build: case_sheet,
        on_stored: Some(file_case_sheet),
    }];
    #[cfg(feature = "billing")]
    sources.extend([
        Source {
            template_code: "payer_split_insurer",
            build: insurer_share,
            on_stored: None,
        },
        Source {
            template_code: "payer_split_patient",
            build: patient_share,
            on_stored: None,
        },
    ]);
    #[cfg(feature = "specialty")]
    sources.push(Source {
        template_code: "spectacle_prescription",
        build: spectacle_rx,
        on_stored: None,
    });
    sources
});

/// The insurer's share of a split bill.
#[cfg(feature = "billing")]
fn insurer_share<'a>(state: &'a AppState, claims: &'a Claims, id: Uuid) -> Pending<'a, Value> {
    Box::pin(split_document_context(state, claims, id, Payer::ThirdParty))
}

/// The patient's share of a split bill.
#[cfg(feature = "billing")]
fn patient_share<'a>(state: &'a AppState, claims: &'a Claims, id: Uuid) -> Pending<'a, Value> {
    Box::pin(split_document_context(state, claims, id, Payer::Patient))
}

/// The spectacle prescription from a signed eye exam.
#[cfg(feature = "specialty")]
fn spectacle_rx<'a>(state: &'a AppState, claims: &'a Claims, id: Uuid) -> Pending<'a, Value> {
    Box::pin(medbrains_specialty::ophtho_print::spectacle_rx_context(
        state, claims, id,
    ))
}

/// A visit's case sheet.
fn case_sheet<'a>(state: &'a AppState, claims: &'a Claims, id: Uuid) -> Pending<'a, Value> {
    Box::pin(async move {
        medbrains_clinical_notes::print::case_sheet_context(state, claims, id)
            .await
            .map(|(context, _)| context)
    })
}

/// Files a printed case sheet to the visit's medical record as it is made.
fn file_case_sheet<'a>(
    tx: &'a mut Tx<'_>,
    tenant_id: Uuid,
    encounter_id: Uuid,
    output_id: Uuid,
) -> Pending<'a, bool> {
    Box::pin(medbrains_clinical_notes::print::file_to_mrd(
        tx,
        tenant_id,
        encounter_id,
        output_id,
    ))
}

#[cfg(test)]
mod tests {
    /// Every installed source names a built-in template, once: a typo would
    /// leave that document unprintable.
    #[test]
    fn each_source_is_a_built_in_template_once() {
        let codes: Vec<&str> = super::SOURCES.iter().map(|s| s.template_code).collect();
        for code in &codes {
            assert!(
                medbrains_print::templates::find_template(code).is_some(),
                "{code}"
            );
            assert_eq!(codes.iter().filter(|c| *c == code).count(), 1, "{code}");
        }
    }

    /// `install_all` (run by the server's router) hands every brick-owned
    /// template to the renderer; a missed install leaves it unprintable.
    #[test]
    fn install_all_gives_the_renderer_every_brick_document() {
        crate::install_all();
        for code in [
            "payer_split_insurer",
            "payer_split_patient",
            "spectacle_prescription",
            "clinical_notes",
        ] {
            assert!(
                medbrains_documents_render::sources::find(code).is_some(),
                "{code}"
            );
        }
    }
}
