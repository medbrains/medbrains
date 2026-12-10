//! Shared LLM access for the AI-assisted routes (custom-code generation,
//! LMS course generation, the clinical chat assistant).
//!
//! Resolves the AI provider per tenant (see [`provider_from`] for the order):
//! the hospital's own choice in `tenant_settings` (category `ai`, key `config`
//! → `{ provider, model, api_key_secret, ollama_url }`), then the
//! `AI_PROVIDER` / `AI_MODEL` environment. Anthropic has no API key:
//! its access token comes from workload identity federation with this
//! machine's AWS identity (`medbrains_anthropic_auth`, installed by the server
//! binary, see [`anthropic`]).
//! Other providers' keys resolve through the configured
//! [`SecretResolver`](medbrains_core::secrets::SecretResolver) when an
//! `api_key_secret` short name is set (always inside the hospital's own
//! namespace, see [`AI_SECRET_PURPOSE`]), else from their environment variable.

use medbrains_core::ai_redact::Redacted;
use rig::DynModel;
use rig::operation::Completion;
use serde::{Serialize, de::DeserializeOwned};
use uuid::Uuid;

use medbrains_server_core::error::AppError;
use medbrains_server_core::state::AppState;

/// Default model when the tenant has not configured one.
const DEFAULT_MODEL: &str = rig::providers::anthropic::CLAUDE_SONNET_4_6;

pub mod anthropic;
pub mod bedrock_audio;
pub mod local_address;
pub mod transcribe_audio;
mod transcribe_wire;

/// Resolved per-tenant AI provider settings.
pub struct AiConfig {
    pub provider: String,
    pub model: String,
    /// The provider credential: an API key, or for Anthropic a short-lived
    /// federated access token. Never printed (see the `Debug` impl).
    pub api_key: String,
    /// The hospital's AI switch ([`ai_switched_on`]): off unless turned on. Gates the
    /// chat assistant (and dictation drafts); extraction features do not read it.
    pub enabled: bool,
    /// `ai.config.typed_actions` (default on): the assistant reads registration and
    /// OPD through the bricks' typed actions, not those bricks' GET endpoints.
    pub typed_actions: bool,
    /// Where a local (`ollama`) model is served, when a feature names its own
    /// machine (dictation's `llm_url`); `None` reads `OLLAMA_API_BASE_URL`.
    pub base_url: Option<String>,
}

impl std::fmt::Debug for AiConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AiConfig")
            .field("provider", &self.provider)
            .field("model", &self.model)
            .field("enabled", &self.enabled)
            .finish_non_exhaustive()
    }
}

/// Resolve the tenant's AI provider config (provider/model/key/enabled) from
/// `tenant_settings`, with env-var fallbacks so existing deployments keep working.
pub async fn resolve_config(state: &AppState, tenant_id: &Uuid) -> Result<AiConfig, AppError> {
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, tenant_id).await?;
    let stored = sqlx::query_scalar::<_, serde_json::Value>(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = 'ai' AND key = 'config' AND deleted_at IS NULL",
    )
    .bind(*tenant_id)
    .fetch_optional(&mut *tx)
    .await?;
    tx.commit().await?;

    let cfg = stored.unwrap_or_default();
    let str_field = |name: &str| {
        cfg.get(name)
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
    };

    let (provider, _) = effective_provider(&cfg);
    if provider == "off" {
        return Err(not_available("AI is off for this hospital"));
    }
    let default_model = match provider.as_str() {
        "openrouter" => "openai/gpt-4o-mini",
        "bedrock" => "openai.gpt-oss-120b-1:0",
        "ollama" => "llama3.2",
        _ => DEFAULT_MODEL,
    };
    let model = str_field("model")
        .map(str::to_owned)
        .or_else(|| std::env::var("AI_MODEL").ok())
        .unwrap_or_else(|| default_model.to_owned());
    let enabled = ai_switched_on(&cfg);
    let typed_actions = switch_on(&cfg, "typed_actions");

    // The hospital's own model machine; refused unless it is on its own network.
    let base_url = match str_field("ollama_url").filter(|_| provider == "ollama") {
        Some(url) if local_address::is_local_url(url) => Some(url.to_owned()),
        Some(_) => return Err(not_available("ai.config.ollama_url is not a local address")),
        None => None,
    };
    // Ollama is keyless (local); Anthropic is federated (no key exists).
    // Others resolve a key from the secret store or env.
    let api_key = match provider.as_str() {
        "ollama" => String::new(),
        "anthropic" => anthropic::access_token().await?,
        _ => match str_field("api_key_secret") {
            Some(name) => tenant_key(state, tenant_id, name).await?,
            None => {
                let env_var = match provider.as_str() {
                    "bedrock" => "BEDROCK_API_KEY",
                    _ => "OPENROUTER_API_KEY",
                };
                std::env::var(env_var).map_err(|_| {
                    not_available(format!(
                        "no AI provider key: set tenant ai.config.api_key_secret or {env_var}"
                    ))
                })?
            }
        },
    };

    Ok(AiConfig {
        provider,
        model,
        api_key,
        enabled,
        typed_actions,
        base_url,
    })
}

/// Who chose the provider a hospital's AI calls go to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderSource {
    /// The hospital's admin picked it on the AI settings card.
    Hospital,
    /// The server's `AI_PROVIDER` set it for the node.
    Server,
    /// Nobody chose one: the hospital's own on-prem model, never a cloud.
    Default,
}

/// The provider a hospital's AI calls go to, and who chose it, from its
/// stored `ai.config` and this server's environment. Shown on the AI
/// settings card so a hospital never runs a provider it cannot see.
#[must_use]
pub fn effective_provider(cfg: &serde_json::Value) -> (String, ProviderSource) {
    let stored = cfg.get("provider").and_then(serde_json::Value::as_str);
    provider_from(stored, std::env::var("AI_PROVIDER").ok().as_deref())
}

/// [`effective_provider`] without the environment. The order: the provider the
/// hospital's admin chose (`off` included), else the server's `AI_PROVIDER`,
/// else the on-prem model (`ollama`): nothing configured never means a cloud
/// (gateway decision D1).
#[must_use]
pub fn provider_from(stored: Option<&str>, env: Option<&str>) -> (String, ProviderSource) {
    let chosen = |v: Option<&str>| {
        v.map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };
    if let Some(p) = chosen(stored) {
        (p, ProviderSource::Hospital)
    } else if let Some(p) = chosen(env) {
        (p, ProviderSource::Server)
    } else {
        ("ollama".to_owned(), ProviderSource::Default)
    }
}

/// Whether the hospital's AI switch (`ai.config.assistant_enabled`) is on: only
/// when stored as `true`, so a hospital nobody switched on has no AI (gateway
/// decision D2). The one reading, for the assistant, dictation and the card.
#[must_use]
pub fn ai_switched_on(cfg: &serde_json::Value) -> bool {
    cfg.get("assistant_enabled")
        .and_then(serde_json::Value::as_bool)
        == Some(true)
}

/// Whether the `ai.config` switch `key` is on: on unless stored as `false`. The AI
/// settings screen (`medbrains-infra-settings`) reads `typed_actions` the same way.
fn switch_on(cfg: &serde_json::Value, key: &str) -> bool {
    cfg.get(key).and_then(serde_json::Value::as_bool) != Some(false)
}

/// Secret-store purpose of a hospital's AI provider key: its short name in
/// `ai.config.api_key_secret` resolves to `medbrains/<env>/<tenant>/ai-<name>`.
pub const AI_SECRET_PURPOSE: &str = "ai";

/// The hospital's own AI key, named by the short name it stored.
///
/// A stored name outside the hospital's namespace is refused and logged
/// before the resolver is asked.
///
/// # Errors
/// `BadRequest` when the name is refused or the secret cannot be read.
async fn tenant_key(state: &AppState, tenant_id: &Uuid, name: &str) -> Result<String, AppError> {
    use medbrains_core::secrets::{TenantSecretError, resolve_tenant_secret};
    resolve_tenant_secret(
        state.secret_resolver.as_ref(),
        tenant_id,
        AI_SECRET_PURPOSE,
        name,
    )
    .await
    .map_err(|e| {
        if matches!(e, TenantSecretError::Refused(_)) {
            tracing::warn!(%tenant_id, "ai: stored api_key_secret is outside the hospital's namespace; refused");
        }
        AppError::BadRequest(format!("The AI provider key could not be used: {e}"))
    })
}

/// The OpenAI-compatible chat-completions base URL for a provider, or `None`
/// for providers that don't speak the OpenAI wire format natively (anthropic).
///
/// Callers that need raw function-calling (e.g. the simulator's native tool
/// loop) resolve the base here and POST `{base}/chat/completions` themselves.
///
/// # Errors
/// `ServiceUnavailable` when Bedrock is configured for a region outside India.
pub fn openai_compat_base_url(provider: &str) -> Result<Option<String>, AppError> {
    match provider {
        "openrouter" => Ok(Some("https://openrouter.ai/api/v1".to_owned())),
        "bedrock" => bedrock_base_url().map(Some),
        _ => Ok(None),
    }
}

/// The only regions a Bedrock call may go to. Every assistant call can carry
/// patient data, and patient data never leaves India (DPDP s.16).
pub const INDIA_REGIONS: [&str; 2] = ["ap-south-1", "ap-south-2"];

/// Bedrock's OpenAI-compatible base URL, from `BEDROCK_BASE_URL` or
/// `BEDROCK_REGION` (default `ap-south-1`). `AWS_REGION` is deliberately not
/// read: it is set for other AWS work and once sent chats to the US.
///
/// # Errors
/// `ServiceUnavailable` when the region or URL is outside [`INDIA_REGIONS`]:
/// nothing is sent.
pub fn bedrock_base_url() -> Result<String, AppError> {
    let region = std::env::var("BEDROCK_REGION").ok();
    let base = std::env::var("BEDROCK_BASE_URL").ok();
    bedrock_url_from(region.as_deref(), base.as_deref())
        .map_err(|why| AppError::ServiceUnavailable(format!("AI refused: {why}")))
}

/// [`bedrock_base_url`] without the environment, for tests and preflight.
///
/// # Errors
/// Why the region or URL is refused.
pub fn bedrock_url_from(region: Option<&str>, base: Option<&str>) -> Result<String, String> {
    if let Some(base) = base.map(str::trim).filter(|b| !b.is_empty()) {
        let host = base
            .strip_prefix("https://")
            .and_then(|rest| rest.split(['/', ':']).next())
            .unwrap_or_default();
        let in_india = host.ends_with(".amazonaws.com")
            && host.split('.').any(|label| INDIA_REGIONS.contains(&label));
        return if in_india {
            Ok(base.trim_end_matches('/').to_owned())
        } else {
            Err(format!(
                "BEDROCK_BASE_URL must be an https Bedrock endpoint in {} (patient data stays in India)",
                INDIA_REGIONS.join(" or ")
            ))
        };
    }
    let region = region
        .map(str::trim)
        .filter(|r| !r.is_empty())
        .unwrap_or(INDIA_REGIONS[0]);
    if INDIA_REGIONS.contains(&region) {
        Ok(format!(
            "https://bedrock-runtime.{region}.amazonaws.com/openai/v1"
        ))
    } else {
        Err(format!(
            "BEDROCK_REGION={region} is outside India; use {} (patient data stays in India)",
            INDIA_REGIONS.join(" or ")
        ))
    }
}

/// The answer when text could not be made safe for a model: the AI call is
/// refused and nothing is sent. Fail closed, and say so — never fall back to
/// sending the text as it was.
#[must_use]
pub fn unsafe_to_send(err: &medbrains_core::ai_redact::RedactError) -> AppError {
    // The error names only the kind of identifier, never its value; the
    // response's warn log records the refusal.
    AppError::ServiceUnavailable(format!("{AI_UNSAFE} ({err})"))
}

/// What the user is told when the AI provider is not set up or cannot be
/// reached. Why is in the server log, never in the answer.
pub const AI_NOT_AVAILABLE: &str = "The assistant is not available right now. Carry on without \
                                    it, or ask your administrator to check the AI settings.";

/// The 503 for an AI provider that is not set up or cannot be reached: the
/// user gets [`AI_NOT_AVAILABLE`], the log gets `why` (configuration or
/// sign-in detail only, never a prompt or patient data).
pub fn not_available(why: impl std::fmt::Display) -> AppError {
    tracing::warn!(target: "ai", %why, "AI provider not available");
    AppError::ServiceUnavailable(AI_NOT_AVAILABLE.to_owned())
}

/// What the user is told when an AI call was refused for safety.
pub const AI_UNSAFE: &str =
    "Couldn't run the AI safely, so nothing was sent to it. Carry on without it, or try again.";

/// Redact free text for a one-off model call with no patient in scope.
///
/// # Errors
/// [`unsafe_to_send`] when the text cannot be made safe.
pub fn redact_standalone(text: &str) -> Result<Redacted, AppError> {
    medbrains_core::ai_redact::Redactor::new(
        medbrains_core::ai_redact::PseudonymMap::default(),
        &medbrains_core::ai_redact::KnownIdentifiers::default(),
        chrono::Utc::now().date_naive(),
    )
    .redact(text)
    .map_err(|e| unsafe_to_send(&e))
}

/// Redact text about a subject, not a person (a course topic): identifiers
/// still go, but naming a clinical class (HIV, mental health) is allowed —
/// it is the subject. Never for text taken from a patient's record.
///
/// # Errors
/// [`unsafe_to_send`] when the text cannot be made safe.
pub fn redact_topic(text: &str) -> Result<Redacted, AppError> {
    medbrains_core::ai_redact::Redactor::new(
        medbrains_core::ai_redact::PseudonymMap::default(),
        &medbrains_core::ai_redact::KnownIdentifiers::default(),
        chrono::Utc::now().date_naive(),
    )
    .allowing_clinical_topics()
    .redact(text)
    .map_err(|e| unsafe_to_send(&e))
}

/// Run a structured extraction with the tenant's configured AI provider.
///
/// `T` is the schema the model must return; it is extracted type-safely via
/// rig. Both texts are [`Redacted`]: nothing reaches the model unredacted.
/// Returns a `BadRequest` if the provider/key is unconfigured or the model
/// call fails.
pub async fn extract<T>(
    state: &AppState,
    tenant_id: &Uuid,
    preamble: &Redacted,
    prompt: &Redacted,
) -> Result<T, AppError>
where
    T: schemars::JsonSchema + DeserializeOwned + Serialize + Send + Sync + 'static,
{
    let cfg = resolve_config(state, tenant_id).await?;
    if !cfg.enabled {
        return Err(AppError::ForbiddenReason(
            "AI is switched off for this hospital.".to_owned(),
        ));
    }
    extract_with(&cfg, preamble, prompt).await
}

/// [`extract`] with a provider the caller has already chosen: a feature that
/// must stay on the hospital's own model (dictation) passes a local config
/// rather than the tenant's assistant provider. Same [`Redacted`] rule.
///
/// # Errors
/// `BadRequest` when the model cannot be built or the call fails.
pub async fn extract_with<T>(
    cfg: &AiConfig,
    preamble: &Redacted,
    prompt: &Redacted,
) -> Result<T, AppError>
where
    T: schemars::JsonSchema + DeserializeOwned + Serialize + Send + Sync + 'static,
{
    let extractor = rig_agent::extractor::ExtractorBuilder::<T>::new(completion_model(cfg)?)
        .append_preamble(preamble.for_model())
        .max_tokens(u64::from(medbrains_core::ai_guard::MAX_ANSWER_TOKENS))
        .build();
    extractor
        .extract(prompt.for_model())
        .await
        .map(|typed| typed.output)
        .map_err(|e| AppError::BadRequest(format!("AI generation failed: {e}")))
}

/// The one place a model is built. Every provider type stays in this module
/// (and [`anthropic`]): callers get a provider-neutral model and hand it only
/// [`Redacted`] text.
///
/// - `anthropic`: federated bearer, Anthropic's host only, cached prefix.
/// - `bedrock`: the OpenAI-compatible endpoint, refused outside India.
/// - `openrouter`, `ollama`: dev/local.
///
/// # Errors
/// `ServiceUnavailable` for a Bedrock region outside India; `BadRequest` for
/// an unknown provider.
pub fn completion_model(cfg: &AiConfig) -> Result<DynModel<Completion>, AppError> {
    use rig::providers::{ollama::OllamaConfig, openai::OpenAIConfig, openrouter};
    let model = cfg.model.as_str();
    Ok(match cfg.provider.as_str() {
        "anthropic" => anthropic::model(&cfg.api_key, model)?.into(),
        // Bedrock's OpenAI-compatible endpoint speaks Chat Completions (gpt-oss).
        "bedrock" => OpenAIConfig::new(cfg.api_key.clone())
            .with_base_url(bedrock_base_url()?)
            .client()
            .chat(model)
            .into(),
        "openrouter" => openrouter::new(cfg.api_key.clone())
            .completion(model)
            .into(),
        "ollama" => {
            let base = cfg.base_url.clone().unwrap_or_else(|| {
                std::env::var("OLLAMA_API_BASE_URL")
                    .unwrap_or_else(|_| "http://localhost:11434".to_owned())
            });
            OllamaConfig::new()
                .with_base_url(base)
                .client()
                .completion(model)
                .into()
        }
        other => {
            return Err(AppError::BadRequest(format!(
                "AI provider '{other}' is not supported by this build"
            )));
        }
    })
}

#[cfg(test)]
mod tests {
    use super::{ProviderSource, bedrock_url_from, provider_from};

    #[test]
    fn the_hospitals_choice_wins_then_the_server() {
        use ProviderSource::{Default, Hospital, Server};
        for (stored, env, want, source) in [
            (Some("ollama"), Some("bedrock"), "ollama", Hospital),
            (Some("off"), Some("bedrock"), "off", Hospital),
            (Some(" "), Some("bedrock"), "bedrock", Server),
            (None, None, "ollama", Default),
            (None, Some(""), "ollama", Default),
        ] {
            assert_eq!(provider_from(stored, env), (want.to_owned(), source));
        }
    }

    #[test]
    fn ai_is_off_unless_switched_on() {
        use serde_json::json;
        assert!(super::ai_switched_on(&json!({ "assistant_enabled": true })));
        for off in [
            json!({}),
            json!(null),
            json!({ "assistant_enabled": false }),
        ] {
            assert!(!super::ai_switched_on(&off), "{off}");
        }
    }

    #[test]
    fn bedrock_defaults_to_mumbai() {
        assert_eq!(
            bedrock_url_from(None, None).as_deref(),
            Ok("https://bedrock-runtime.ap-south-1.amazonaws.com/openai/v1")
        );
        assert!(bedrock_url_from(Some("ap-south-2"), None).is_ok_and(|u| u.contains("ap-south-2")));
    }

    #[test]
    fn bedrock_refuses_regions_outside_india() {
        assert!(bedrock_url_from(Some("us-east-1"), None).is_err());
        assert!(bedrock_url_from(Some("eu-west-1"), None).is_err());
        let us = "https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1";
        assert!(bedrock_url_from(Some("ap-south-1"), Some(us)).is_err());
        assert!(bedrock_url_from(None, Some("https://ap-south-1.evil.example/v1")).is_err());
        assert!(
            bedrock_url_from(
                None,
                Some("http://bedrock-runtime.ap-south-1.amazonaws.com")
            )
            .is_err()
        );
        let vpce = "https://vpce-1.bedrock-runtime.ap-south-1.vpce.amazonaws.com/openai/v1/";
        assert_eq!(
            bedrock_url_from(None, Some(vpce)).as_deref(),
            Ok(vpce.trim_end_matches('/'))
        );
    }
}
