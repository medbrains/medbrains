//! The hospital's AI settings (`tenant_settings` category `ai`, key `config`), read by
//! `medbrains_server_services::llm::resolve_config`. The API key is never stored here.
//!
//! A save changes only the fields it sends: every other stored key
//! (`assistant_enabled`, `api_key_secret`, ...) is kept. A save that rewrote the
//! whole config once turned AI back on for a hospital that had turned it off.

use axum::extract::rejection::JsonRejection;
use axum::{Extension, Json, extract::State};
use medbrains_core::permissions;
use medbrains_server_services::llm::{self, ProviderSource, local_address::is_local_url};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::{AppError, AppState, Claims, require_permission};

/// What a hospital's admin may pick: `off`, an on-prem model, Bedrock in India,
/// or Anthropic (outside India, synthetic or test data only). An empty provider
/// follows the server (`AI_PROVIDER`).
const PROVIDERS: [&str; 4] = ["off", "ollama", "bedrock", "anthropic"];

#[derive(Debug, Serialize)]
pub struct AiSettings {
    /// The provider this hospital's admin chose; `None` follows the server.
    pub provider: Option<String>,
    /// Where AI calls actually go, and who chose that.
    pub effective_provider: String,
    pub provider_source: ProviderSource,
    pub model: String,
    /// The assistant reads registration and OPD through typed actions (default on).
    pub typed_actions: bool,
    /// The hospital's AI switch (`false` turns the assistant and dictation drafts off).
    pub assistant_enabled: bool,
    /// The hospital's own model machine, for `ollama`.
    pub ollama_url: String,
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
    let (effective_provider, provider_source) = llm::effective_provider(cfg);
    AiSettings {
        provider: field("provider"),
        effective_provider,
        provider_source,
        model: field("model").unwrap_or_default(),
        typed_actions: on("typed_actions"),
        assistant_enabled: on("assistant_enabled"),
        ollama_url: field("ollama_url").unwrap_or_default(),
    }
}

/// GET /api/admin/ai-settings
pub async fn get_ai_settings(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<AiSettings>, AppError> {
    require_permission(&claims, permissions::admin::settings::general::MANAGE)?;
    Ok(Json(settings_view(&stored_config(&state, &claims).await?)))
}

/// The hospital's stored AI config, or `null` when it has none.
async fn stored_config(state: &AppState, claims: &Claims) -> Result<Value, AppError> {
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
    Ok(stored.unwrap_or_default())
}

/// Why a config may not be saved: a provider this build does not offer, an
/// on-prem model off the hospital's network, or Bedrock outside India.
fn why_refused(cfg: &Value) -> Option<String> {
    let text = |name: &str| cfg.get(name).and_then(Value::as_str).unwrap_or_default();
    let (provider, url) = (text("provider"), text("ollama_url"));
    if !provider.is_empty() && !PROVIDERS.contains(&provider) {
        return Some(format!(
            "AI provider '{provider}' is not supported by this build"
        ));
    }
    if !url.is_empty() && !is_local_url(url) {
        return Some("The model address must be this machine or the hospital's own network: an IP address or localhost".to_owned());
    }
    if provider == "ollama" && url.is_empty() {
        return Some("Enter the address of the hospital's own model machine".to_owned());
    }
    match (provider, llm::bedrock_base_url()) {
        ("bedrock", Err(AppError::ServiceUnavailable(why))) => Some(why),
        _ => None,
    }
}

/// A save: only the fields sent are changed.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateAiSettings {
    /// One of [`PROVIDERS`], or empty to follow the server.
    pub provider: Option<String>,
    pub model: Option<String>,
    pub typed_actions: Option<bool>,
    pub assistant_enabled: Option<bool>,
    pub ollama_url: Option<String>,
}

impl UpdateAiSettings {
    /// The keys this save writes, text trimmed; nothing for a field not sent.
    /// An empty provider is stored as `null`: the hospital follows the server.
    fn changes(&self) -> Map<String, Value> {
        let text = |v: &Option<String>| v.as_deref().map(|s| Value::from(s.trim()));
        let switch = |v: Option<bool>| v.map(Value::Bool);
        let provider = text(&self.provider).map(|p| {
            if p.as_str() == Some("") {
                Value::Null
            } else {
                p
            }
        });
        [
            ("provider", provider),
            ("model", text(&self.model)),
            ("ollama_url", text(&self.ollama_url)),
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

    let changes = body.changes();
    let mut merged = match stored_config(&state, &claims).await? {
        Value::Object(map) => map,
        _ => Map::new(),
    };
    merged.extend(changes.clone());
    if let Some(why) = why_refused(&Value::Object(merged)) {
        return Err(AppError::BadRequest(why));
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
        &Value::Object(changes),
    )
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(settings_view(&saved)))
}
