//! The hospital's AI settings (`tenant_settings` category `ai`, key `config`), read by
//! `medbrains_server_services::llm::resolve_config`. The API key is never stored here.
//!
//! A save changes only the fields it sends: every other stored key
//! (`assistant_enabled`, `api_key_secret`, ...) is kept. A save that rewrote the
//! whole config once turned AI back on for a hospital that had turned it off.

use axum::extract::rejection::JsonRejection;
use axum::{Extension, Json, extract::State};
use medbrains_core::permissions;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::{AppError, AppState, Claims, require_permission};

#[derive(Debug, Serialize)]
pub struct AiSettings {
    pub provider: String,
    pub model: String,
    /// The assistant reads registration and OPD through typed actions (default on).
    pub typed_actions: bool,
    /// The hospital's AI switch (`false` turns the assistant and dictation drafts off).
    pub assistant_enabled: bool,
}

/// The card's view of a stored config. Unset switches read as on, as
/// `medbrains_server_services::llm::resolve_config` reads them.
fn settings_view(cfg: &Value) -> AiSettings {
    let field = |name: &str| {
        cfg.get(name)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
    };
    let on = |name: &str| cfg.get(name).and_then(Value::as_bool) != Some(false);
    AiSettings {
        provider: field("provider").unwrap_or_else(|| "anthropic".to_owned()),
        model: field("model").unwrap_or_default(),
        typed_actions: on("typed_actions"),
        assistant_enabled: on("assistant_enabled"),
    }
}

/// GET /api/admin/ai-settings
pub async fn get_ai_settings(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<AiSettings>, AppError> {
    require_permission(&claims, permissions::admin::settings::general::MANAGE)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    let stored = sqlx::query_scalar!(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = 'ai' AND key = 'config' AND deleted_at IS NULL",
        claims.tenant_id,
    )
    .fetch_optional(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(settings_view(&stored.unwrap_or_default())))
}

/// A save: only the fields sent are changed.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateAiSettings {
    pub provider: Option<String>,
    pub model: Option<String>,
    pub typed_actions: Option<bool>,
    pub assistant_enabled: Option<bool>,
}

impl UpdateAiSettings {
    /// The keys this save writes, text trimmed; nothing for a field not sent.
    fn changes(&self) -> Map<String, Value> {
        let text = |v: &Option<String>| v.as_deref().map(|s| Value::from(s.trim()));
        let switch = |v: Option<bool>| v.map(Value::Bool);
        [
            ("provider", text(&self.provider)),
            ("model", text(&self.model)),
            ("typed_actions", switch(self.typed_actions)),
            ("assistant_enabled", switch(self.assistant_enabled)),
        ]
        .into_iter()
        .filter_map(|(key, value)| value.map(|v| (key.to_owned(), v)))
        .collect()
    }
}

/// PUT /api/admin/ai-settings
pub async fn update_ai_settings(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    body: Result<Json<UpdateAiSettings>, JsonRejection>,
) -> Result<Json<AiSettings>, AppError> {
    require_permission(&claims, permissions::admin::settings::general::MANAGE)?;
    let Json(body) = body?;

    if let Some(provider) = body.provider.as_deref().map(str::trim)
        && provider != "anthropic"
    {
        return Err(AppError::BadRequest(format!(
            "AI provider '{provider}' is not supported by this build"
        )));
    }

    // Merged in the database: a key this save does not send is kept, and a
    // soft-deleted config starts again from nothing. Anthropic has no key to
    // store: access is AWS identity federation (`ai.anthropic_federation`).
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    let saved = sqlx::query_scalar!(
        "INSERT INTO tenant_settings (tenant_id, category, key, value) \
         VALUES ($1, 'ai', 'config', $2) \
         ON CONFLICT (tenant_id, category, key) \
         DO UPDATE SET value = CASE WHEN tenant_settings.deleted_at IS NULL \
                                     AND jsonb_typeof(tenant_settings.value) = 'object' \
                                    THEN tenant_settings.value ELSE '{}'::jsonb END || EXCLUDED.value, \
                       deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, updated_at = now() \
         RETURNING value",
        claims.tenant_id,
        &Value::Object(body.changes()),
    )
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(settings_view(&saved)))
}
