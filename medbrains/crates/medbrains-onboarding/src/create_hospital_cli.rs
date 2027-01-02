//! `medbrains-server create-hospital` operator subcommand (#6059).

use std::io::Read;

use crate::create_hospital::{NewHospital, create_hospital};

const USAGE: &str = "usage: medbrains-server create-hospital --code=<CODE> --name=<NAME> \
    --type=<TYPE> --admin-user=<USER> --admin-email=<EMAIL> --admin-name=<NAME> \
    [--country=<ISO2>] [--specialty=<SYSTEM>]  (reads admin password from stdin)";

/// Parses `--key=value` CLI flags into a `NewHospital` with `admin_password` attached.
///
/// # Errors
/// Returns a usage error string when required flags are missing, unknown, or `--password` is used.
pub fn parse_args(args: &[String], password: String) -> Result<NewHospital, String> {
    let (mut code, mut name, mut kind) = (None, None, None);
    let (mut user, mut email, mut full_name) = (None, None, None);
    let (mut country, mut specialty) = (None, None);
    for arg in args {
        let Some((flag, val)) = arg.split_once('=') else {
            return Err(format!("invalid argument '{arg}'; {USAGE}"));
        };
        let value = val.trim().to_owned();
        match flag {
            "--code" => code = Some(value),
            "--name" => name = Some(value),
            "--type" => kind = Some(value),
            "--admin-user" => user = Some(value),
            "--admin-email" => email = Some(value),
            "--admin-name" => full_name = Some(value),
            "--country" => country = Some(value),
            "--specialty" => specialty = Some(value),
            "--password" => return Err("password must be passed on stdin, never as a flag".into()),
            _ => return Err(format!("unknown flag '{flag}'; {USAGE}")),
        }
    }
    Ok(NewHospital {
        code: req(code, "--code")?,
        name: req(name, "--name")?,
        hospital_type: req(kind, "--type")?,
        admin_username: req(user, "--admin-user")?,
        admin_email: req(email, "--admin-email")?,
        admin_full_name: req(full_name, "--admin-name")?,
        admin_password: password,
        country_code: country.filter(|s| !s.is_empty()),
        specialty_system: specialty.filter(|s| !s.is_empty()),
    })
}

/// Returns `value` when present and non-empty.
fn req(value: Option<String>, name: &str) -> Result<String, String> {
    value
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("missing required flag {name}; {USAGE}"))
}

/// Reads the initial admin password from stdin and strips trailing line endings.
fn read_password_from_stdin() -> Result<String, String> {
    let mut raw = String::new();
    std::io::stdin()
        .read_to_string(&mut raw)
        .map_err(|e| format!("failed to read admin password from stdin: {e}"))?;
    let trimmed = raw.trim_end_matches(['\r', '\n']).to_owned();
    if trimmed.is_empty() {
        return Err("admin password on stdin must not be empty".to_owned());
    }
    Ok(trimmed)
}

/// Runs `medbrains-server create-hospital` and reconciles built-in roles with no restart.
///
/// # Errors
/// Returns flag, stdin, database, validation, conflict, or role-reconciliation errors.
pub async fn run(default_db_url: &str, args: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    let password = read_password_from_stdin()?;
    let input = parse_args(args, password)?;
    let db_url = std::env::var("MIGRATION_DATABASE_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_db_url.to_owned());
    let pool = medbrains_db::pool::create_pool(&db_url).await?;
    let created = create_hospital(&pool, &input).await?;
    let roles_synced = medbrains_seed::reconcile_built_in_roles(&pool).await?;
    tracing::info!(
        tenant_id = %created.tenant_id,
        user_id = %created.user_id,
        code = %created.code,
        roles_synced,
        "hospital created with built-in roles reconciled"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Converts string slices into owned CLI argument strings.
    fn to_args(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn parses_flags_and_rejects_password_or_missing() -> Result<(), String> {
        let input = parse_args(
            &to_args(&[
                "--code=HOSPB",
                "--name=Hospital B",
                "--type=multi_specialty",
                "--admin-user=adminb",
                "--admin-email=admin@hospb.example",
                "--admin-name=Admin B",
                "--country=IN",
                "--specialty=allopathy",
            ]),
            "Strong!Passphrase#9421".to_owned(),
        )?;
        assert_eq!(input.code, "HOSPB");
        assert_eq!(input.country_code.as_deref(), Some("IN"));
        assert!(parse_args(&to_args(&["--password=secret"]), "x".into()).is_err());
        assert!(parse_args(&to_args(&["--code=HOSPB"]), "x".into()).is_err());
        Ok(())
    }
}
