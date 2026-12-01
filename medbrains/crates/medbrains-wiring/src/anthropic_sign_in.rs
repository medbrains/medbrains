//! Anthropic sign-in, kept out of `medbrains-server-services` so only the
//! server binary builds the AWS SDK behind workload identity federation.

/// Anthropic sign-in by workload identity federation, installed into the LLM
/// layer by [`crate::install_all`], so only the server builds the AWS SDK it
/// needs.
pub(crate) fn sign_in() -> std::pin::Pin<Box<dyn Future<Output = Result<String, String>> + Send>> {
    Box::pin(async {
        let cfg =
            medbrains_anthropic_auth::FederationConfig::from_env().map_err(|e| e.to_string())?;
        medbrains_anthropic_auth::access_token(&cfg)
            .await
            .map(|token| token.expose().to_owned())
            .map_err(|e| e.to_string())
    })
}
