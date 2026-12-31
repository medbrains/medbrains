//! Shared `SPICEDB_TOKEN` resolution for `SpiceDB` operator binaries.

use anyhow::bail;

/// Placeholder token allowed only during local development.
const DEFAULT_DEV_TOKEN: &str = "devsecret";

/// Resolves `SPICEDB_TOKEN`, allowing the local `"devsecret"` fallback only in development.
///
/// # Errors
/// Returns an error if the token is missing or equals `"devsecret"` outside development.
pub fn resolve_token(token: Option<String>, medbrains_env: Option<&str>) -> anyhow::Result<String> {
    let is_dev = match medbrains_env.map(str::trim) {
        Some("development") => true,
        Some(_) => false,
        None => cfg!(debug_assertions),
    };
    match token.filter(|t| !t.trim().is_empty()) {
        Some(t) if !is_dev && t.trim().eq_ignore_ascii_case(DEFAULT_DEV_TOKEN) => {
            bail!("SPICEDB_TOKEN cannot be '{DEFAULT_DEV_TOKEN}' outside development");
        }
        Some(t) => Ok(t),
        None if is_dev => Ok(DEFAULT_DEV_TOKEN.to_owned()),
        None => bail!("SPICEDB_TOKEN must be set outside development"),
    }
}

#[cfg(test)]
mod tests {
    use super::resolve_token;

    /// Rejects missing or placeholder tokens outside development while keeping local dev working.
    #[test]
    fn refuses_missing_or_devsecret_outside_development() {
        assert!(resolve_token(None, Some("production")).is_err());
        assert!(resolve_token(Some("devsecret".to_owned()), Some("production")).is_err());
        assert!(resolve_token(Some("DEVSECRET".to_owned()), Some("staging")).is_err());
        assert!(resolve_token(Some("  devsecret  ".to_owned()), Some("custom")).is_err());
        assert_eq!(
            resolve_token(None, Some("development")).ok().as_deref(),
            Some("devsecret")
        );
        assert_eq!(
            resolve_token(Some("real-key".to_owned()), Some("production"))
                .ok()
                .as_deref(),
            Some("real-key")
        );
    }
}
