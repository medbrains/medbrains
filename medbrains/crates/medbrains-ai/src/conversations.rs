//! Conversation history endpoints (`GET /api/ai/conversations` and
//! `GET /api/ai/conversations/{id}/messages`), owner-checked and re-hydrated.

use axum::{
    Extension, Json,
    extract::{Path, State},
};
use medbrains_core::permissions;
use medbrains_server_core::error::AppError;
use medbrains_server_core::middleware::auth::Claims;
use medbrains_server_core::middleware::authorization::require_permission;
use medbrains_server_core::state::AppState;
use serde::Serialize;
use uuid::Uuid;

use crate::redaction;

/// Summary row for the assistant's recent conversations menu.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ConversationSummary {
    pub id: Uuid,
    pub title: Option<String>,
    pub last_message_at: chrono::DateTime<chrono::Utc>,
}

/// Stored message returned when resuming an earlier assistant conversation.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ConversationMessage {
    pub id: Uuid,
    pub role: String,
    pub content: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
    /// Widgets, steps, sources, notices and usage kept with an answer.
    pub parts: Option<serde_json::Value>,
}

/// The caller's own conversations, newest first — the assistant's history menu.
pub async fn list_conversations(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<ConversationSummary>>, AppError> {
    require_permission(&claims, permissions::ai::assistant::USE)?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    let rows = sqlx::query_as::<
        _,
        (
            Uuid,
            Option<String>,
            chrono::DateTime<chrono::Utc>,
            serde_json::Value,
        ),
    >(
        "SELECT id, title, last_message_at, pseudonym_map FROM ai_conversations \
         WHERE tenant_id = $1 AND owner_user_id = $2 AND archived_at IS NULL \
         ORDER BY last_message_at DESC LIMIT 100",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(
        rows.into_iter()
            .map(|(id, title, last_message_at, map)| ConversationSummary {
                id,
                title: title.map(|t| redaction::map_from(Some(map)).rehydrate(&t)),
                last_message_at,
            })
            .collect(),
    ))
}

/// Messages of one conversation — owner-checked, so a thread only reopens for
/// its owner (sharing is a later phase).
pub async fn conversation_messages(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<ConversationMessage>>, AppError> {
    require_permission(&claims, permissions::ai::assistant::USE)?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let owner = sqlx::query_as::<_, (Uuid, serde_json::Value)>(
        "SELECT owner_user_id, pseudonym_map FROM ai_conversations \
         WHERE id = $1 AND tenant_id = $2",
    )
    .bind(id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut *tx)
    .await?;
    let map = match owner {
        Some((o, map)) if o == claims.sub => redaction::map_from(Some(map)),
        Some(_) => return Err(AppError::Forbidden),
        None => return Err(AppError::BadRequest("conversation not found".to_owned())),
    };

    let mut rows = sqlx::query_as::<_, ConversationMessage>(
        "SELECT id, role, content, created_at, parts FROM ai_messages \
         WHERE conversation_id = $1 AND tenant_id = $2 ORDER BY created_at",
    )
    .bind(id)
    .bind(claims.tenant_id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    for row in &mut rows {
        row.content = map.rehydrate(&row.content);
        row.parts = row
            .parts
            .take()
            .and_then(|p| serde_json::from_str(&map.rehydrate(&p.to_string())).ok());
    }
    Ok(Json(rows))
}
