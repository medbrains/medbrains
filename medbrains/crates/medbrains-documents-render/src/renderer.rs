//! The PDF renderer this server prints through, and its failures in words a
//! clinician can act on: "not set up" or "not answering", the detail in the log.

use medbrains_server_core::{error::AppError, state::AppState};

/// The Gotenberg client for the configured renderer, or `None` when
/// `GOTENBERG_URL` is unset. Built here, not in `AppState`, so the print
/// engine stays out of server-core.
#[must_use]
pub fn pdf_client(state: &AppState) -> Option<medbrains_print::gotenberg::GotenbergClient> {
    let r = state.gotenberg.as_ref()?;
    Some(medbrains_print::gotenberg::GotenbergClient::new(
        &r.url,
        r.http.clone(),
    ))
}

/// Shown on the screen when the server has no PDF renderer (`GOTENBERG_URL` unset).
const PDF_PRINTER_NOT_SET_UP: &str =
    "PDF printer not set up on this server. Ask your IT team to install the PDF renderer.";

/// Shown on the screen when the renderer is configured but does not answer.
const PDF_PRINTER_NOT_ANSWERING: &str =
    "PDF printer not answering. Ask your IT team to check the PDF renderer.";

/// The Gotenberg client for the configured renderer; 503 when none is set.
pub(crate) fn renderer(
    state: &AppState,
) -> Result<medbrains_print::gotenberg::GotenbergClient, AppError> {
    pdf_client(state).ok_or_else(|| {
        tracing::warn!("PDF requested but GOTENBERG_URL is unset");
        AppError::ServiceUnavailable(PDF_PRINTER_NOT_SET_UP.to_owned())
    })
}

/// A render failure as a 503 a clinician can act on: an unreachable renderer says so in plain
/// words (the detail goes to the log), anything else keeps its detail for the IT team.
pub(crate) fn render_failure(e: &medbrains_print::PrintError) -> AppError {
    if let medbrains_print::PrintError::GotenbergUnavailable(detail) = e {
        tracing::warn!(%detail, "PDF renderer unreachable");
        return AppError::ServiceUnavailable(PDF_PRINTER_NOT_ANSWERING.to_owned());
    }
    AppError::ServiceUnavailable(format!("pdf render: {e}"))
}

#[cfg(test)]
mod renderer_error_tests {
    use medbrains_print::PrintError;
    use medbrains_server_core::error::AppError;

    use super::{PDF_PRINTER_NOT_ANSWERING, render_failure};

    #[test]
    fn an_unreachable_renderer_reads_as_a_printer_not_answering() {
        let err = render_failure(&PrintError::GotenbergUnavailable(
            "connection refused".into(),
        ));
        assert!(matches!(err, AppError::ServiceUnavailable(m) if m == PDF_PRINTER_NOT_ANSWERING));
    }

    #[test]
    fn a_failed_render_keeps_its_detail_for_the_it_team() {
        let err = render_failure(&PrintError::Render("gotenberg 500: bad html".into()));
        assert!(matches!(err, AppError::ServiceUnavailable(m) if m.contains("bad html")));
    }
}
