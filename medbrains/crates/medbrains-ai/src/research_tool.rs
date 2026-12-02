//! The assistant may prepare a research dataset request — never run one.
//!
//! For holders of `research.dataset.export` only. The tool records a request
//! (purpose, IEC reference, dataset, period) exactly as the Data exports
//! screen would, marked as prepared by the assistant. A second holder must
//! approve it there, and only the requester and approver can download it.
//! The model learns that the request exists; it never receives a row.
//!
//! Recording it is the research module's job. The server installs that call
//! with [`install_export_preparer`], so the assistant does not build research
//! (docs/decisions/2026-12-02-assistant-without-research.md); without it the
//! tool is not offered.

use std::future::Future;
use std::pin::Pin;
use std::sync::OnceLock;

use chrono::NaiveDate;
use medbrains_core::permissions;
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::middleware::authorization::require_permission;
use medbrains_server_core::state::AppState;
use serde_json::{Value, json};

/// A dataset request as the assistant prepares it, for research to record.
#[derive(Debug)]
pub struct ExportAsk {
    pub dataset: String,
    pub period_from: NaiveDate,
    pub period_to: NaiveDate,
    pub purpose: String,
    pub iec_reference: String,
}

/// Records the request as the Data exports screen would, marked as prepared
/// by the assistant; the dataset it recorded.
pub type PrepareExport =
    for<'a> fn(
        &'a AppState,
        &'a Claims,
        ExportAsk,
    ) -> Pin<Box<dyn Future<Output = Result<String, AppError>> + Send + 'a>>;

/// The server's recorder; unset in a binary built without research.
static PREPARE: OnceLock<PrepareExport> = OnceLock::new();

/// Installs research's recorder once, when the router is built; a second
/// call keeps the first.
pub fn install_export_preparer(prepare: PrepareExport) {
    // ponytail: first install wins; there is one research module.
    let _ = PREPARE.set(prepare);
}

/// Whether the tool is given to the model: research is installed to record
/// the request, and the caller holds `research.dataset.export`, so the model
/// never plans around a request it would be refused.
pub(super) fn is_offered(claims: &Claims) -> bool {
    PREPARE.get().is_some()
        && require_permission(claims, permissions::research::dataset::EXPORT).is_ok()
}

#[derive(serde::Deserialize)]
pub(super) struct PrepareArgs {
    dataset: String,
    /// A range placeholder such as `[FY_LAST]`.
    range: String,
    purpose: String,
    iec_reference: String,
}

pub(super) struct PrepareExportTool {
    pub(super) session: super::redaction::Session,
    pub(super) state: AppState,
    pub(super) claims: Claims,
}

impl PrepareExportTool {
    /// Records the request through the installed recorder and tells the model
    /// where it waits; a refusal is returned as text for the model to relay.
    async fn answer(&self, args: PrepareArgs) -> String {
        let Some(prepare) = PREPARE.get() else {
            return "Not prepared: this server has no research module.".to_owned();
        };
        let (period_from, period_to) = super::aggregate_tool::range(&args.range);
        let ask = ExportAsk {
            dataset: args.dataset,
            period_from,
            period_to,
            purpose: args.purpose,
            iec_reference: args.iec_reference,
        };
        match prepare(&self.state, &self.claims, ask).await {
            Ok(dataset) => json!({
                "prepared": true,
                "dataset": dataset,
                "status": "waiting for a second approver",
                "where": "Admin → Research → Data exports",
                "note": "You will not see the data. A different holder of the permission must \
                         approve it; then the requester can download it for 24 hours.",
            })
            .to_string(),
            Err(e) => format!("Not prepared: {e}. Tell the user what is missing."),
        }
    }
}

impl rig::tool::Tool for PrepareExportTool {
    const NAME: &'static str = "prepare_research_export";
    type Error = std::convert::Infallible;
    type Args = PrepareArgs;
    type Output = medbrains_core::ai_redact::Redacted;

    fn description(&self) -> String {
        "Prepare (never run) a request for a de-identified research dataset, when the user asks \
        for data for a study. Needs the dataset (visits, diagnoses, admissions, labs, medicines, vitals, or omop for an OMOP CDM v5.4 bundle), a period \
        placeholder such as [LAST_12_MONTHS] or [FY_LAST], the study's purpose (20+ characters) \
        and its IEC approval reference — ask the user for any they have not given. A second \
        approver must approve it; you never receive the data."
            .to_owned()
    }

    fn parameters(&self) -> Value {
        json!({
            "type": "object",
            "properties": {
                "dataset": { "type": "string", "enum": ["visits", "diagnoses", "admissions", "labs", "medicines", "vitals", "omop"] },
                "range": { "type": "string", "description": "e.g. [LAST_12_MONTHS]" },
                "purpose": { "type": "string" },
                "iec_reference": { "type": "string" }
            },
            "required": ["dataset", "range", "purpose", "iec_reference"]
        })
    }

    async fn call(
        &self,
        _context: &mut rig::tool::ToolContext,
        args: Self::Args,
    ) -> Result<Self::Output, Self::Error> {
        Ok(super::redaction::for_model(
            &self.session,
            &self.answer(args).await,
        ))
    }
}
