//! Read-only listing of dead-lettered outbox events for `/admin/integration-hub` (#6016 F1).
//!
//! Never returns the event `payload` column so clinical PHI stays off the
//! integration screen; exposes only event metadata and a bounded error snippet.

use axum::{Extension, Json, Router, extract::State, routing::get};
use chrono::{DateTime, Utc};
use medbrains_core::permissions;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

/// Maximum dead-letter rows returned in one Integration Hub request.
const DEAD_LETTER_LIMIT: i64 = 100;

/// Metadata for one row in `outbox_dlq`, omitting the raw event payload.
#[derive(Debug, Clone, Serialize, FromRow, PartialEq, Eq)]
pub struct DeadLetterRow {
    pub id: Uuid,
    pub original_event_id: Uuid,
    pub event_type: String,
    pub attempts: i32,
    pub last_error: Option<String>,
    pub moved_at: DateTime<Utc>,
}

/// Truncates and normalizes a raw DLQ error string for safe UI display.
#[must_use]
pub fn sanitize_error_snippet(raw: Option<String>) -> Option<String> {
    let text = raw?;
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let clipped: String = trimmed.chars().take(240).collect();
    Some(clipped)
}

/// Routes for integration dead-letter queue visibility.
pub fn router() -> Router<AppState> {
    Router::new().route("/api/integration/dead-letters", get(list_dead_letters))
}

/// `GET /api/integration/dead-letters` — newest dead-lettered events for this tenant.
///
/// # Errors
/// Returns `403` when the caller lacks `integration.list`, or database errors on query failure.
pub async fn list_dead_letters(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<DeadLetterRow>>, AppError> {
    let permit = medbrains_kernel::authz::permit(&claims, permissions::integration::LIST)?;
    let mut tx = medbrains_kernel::tenant_tx(&state.db, &permit).await?;
    // allow-raw-sql: tenant-scoped read of outbox_dlq metadata (payload intentionally omitted)
    let rows = sqlx::query_as::<_, DeadLetterRow>(
        "SELECT id, original_event_id, event_type, attempts, \
                LEFT(last_error, 240) AS last_error, moved_at \
           FROM outbox_dlq \
          WHERE tenant_id = $1 AND deleted_at IS NULL \
          ORDER BY moved_at DESC \
          LIMIT $2",
    )
    .bind(permit.tenant_id())
    .bind(DEAD_LETTER_LIMIT)
    .fetch_all(&mut *tx)
    .await?
    .into_iter()
    .map(|mut row| {
        row.last_error = sanitize_error_snippet(row.last_error);
        row
    })
    .collect();
    tx.commit().await?;
    Ok(Json(rows))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trims_blank_and_clips_long_error_messages() {
        assert_eq!(sanitize_error_snippet(None), None);
        assert_eq!(sanitize_error_snippet(Some("   \n\t  ".to_owned())), None);
        assert_eq!(
            sanitize_error_snippet(Some("  timeout  ".to_owned())).as_deref(),
            Some("timeout")
        );
        let long = "x".repeat(400);
        assert_eq!(
            sanitize_error_snippet(Some(long)).map(|s| s.chars().count()),
            Some(240)
        );
    }
}
