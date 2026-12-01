//! The documents whose data another brick owns.
//!
//! The payer-split bills (billing), the spectacle prescription (specialty)
//! and the case sheet (clinical notes). Each brick's context builder is
//! installed here by `medbrains-wiring`, so the renderer builds without those
//! bricks and only renders
//! (docs/decisions/2026-12-01-documents-render-without-bricks.md).

use std::future::Future;
use std::pin::Pin;
use std::sync::OnceLock;

use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use serde_json::Value;
use uuid::Uuid;

/// The render's transaction.
pub type Tx<'t> = sqlx::Transaction<'t, sqlx::Postgres>;

/// A brick's answer, borrowed for `'a`.
pub type Pending<'a, T> = Pin<Box<dyn Future<Output = Result<T, AppError>> + Send + 'a>>;

/// Builds a template's context from its source record; the brick checks its
/// own permission and record access.
pub type BuildContext = for<'a> fn(&'a AppState, &'a Claims, Uuid) -> Pending<'a, Value>;

/// Runs in the render's transaction once the PDF is stored:
/// (tenant, source record, document output); true when it filed the print.
pub type OnStored = for<'a, 't> fn(&'a mut Tx<'t>, Uuid, Uuid, Uuid) -> Pending<'a, bool>;

/// One template whose data a brick supplies.
#[derive(Debug, Clone, Copy)]
pub struct Source {
    pub template_code: &'static str,
    pub build: BuildContext,
    pub on_stored: Option<OnStored>,
}

/// The installed sources; unset in a binary built without the bricks, whose
/// templates then answer "no context builder" as an unknown one does.
static SOURCES: OnceLock<&'static [Source]> = OnceLock::new();

/// Installs the brick-owned templates, once, when the router is built; a
/// second call keeps the first.
pub fn install_sources(sources: &'static [Source]) {
    let _ = SOURCES.set(sources);
}

/// The installed source for `template_code`, if a brick supplies it.
pub(crate) fn find(template_code: &str) -> Option<&'static Source> {
    SOURCES
        .get()?
        .iter()
        .find(|s| s.template_code == template_code)
}
