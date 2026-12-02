//! The assistant's research dataset request is recorded by the research
//! module, installed here where both are linked, so the assistant (and every
//! brick that uses it) builds without research
//! (docs/decisions/2026-12-02-assistant-without-research.md).

use std::future::Future;
use std::pin::Pin;

use medbrains_ai::research_tool::ExportAsk;
use medbrains_research::{NewExport, create_request};
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::state::AppState;

/// Records the request through research's own path, with its permission and
/// validation checks, marked as prepared by the assistant; the dataset.
pub(super) fn prepare<'a>(
    state: &'a AppState,
    claims: &'a Claims,
    ask: ExportAsk,
) -> Pin<Box<dyn Future<Output = Result<String, AppError>> + Send + 'a>> {
    Box::pin(async move {
        let new = NewExport {
            dataset: ask.dataset,
            period_from: ask.period_from,
            period_to: ask.period_to,
            purpose: ask.purpose,
            iec_reference: ask.iec_reference,
        };
        Ok(create_request(state, claims, &new, "assistant")
            .await?
            .dataset)
    })
}
