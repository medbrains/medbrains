//! `medbrains-server preflight` subcommand runner.

use medbrains_server_core::config::AppConfig;

/// Connects request and owner pools, runs startup preflight checks, and fails on any `Fail`.
///
/// # Errors
/// Returns database connection errors or a summary when any preflight check fails.
pub async fn run_preflight(config: &AppConfig) -> Result<(), Box<dyn std::error::Error>> {
    let request = medbrains_db::pool::create_pool(&config.database_url).await?;
    let owner = match std::env::var("MIGRATION_DATABASE_URL") {
        Ok(url) if !url.trim().is_empty() => medbrains_db::pool::create_pool(&url).await?,
        _ => request.clone(),
    };
    let secrets = crate::secret_backend::build_secret_resolver().await;
    let findings = crate::preflight::run(
        config,
        secrets.as_ref(),
        &crate::preflight::Pools {
            request: &request,
            owner: &owner,
        },
    )
    .await;
    crate::preflight::log(&findings);
    if findings
        .iter()
        .any(|f| f.level == medbrains_infra_settings::preflight::Level::Fail)
    {
        return Err(crate::preflight::failure_summary(&findings).into());
    }
    tracing::info!(checks = findings.len(), "preflight passed");
    Ok(())
}
