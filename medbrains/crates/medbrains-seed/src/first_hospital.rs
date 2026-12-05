//! The first hospital's own values: its sign-in code and its number prefixes.

/// The first hospital's sign-in code, upper-cased: 2 to 20 of A-Z, 0-9 and inner hyphens.
///
/// The same rule as the `tenants.code` checks, applied here so a bad `MEDBRAINS_SEED_HOSPITAL_CODE`
/// stops the seed with the setting's name instead of a bare constraint violation.
pub(crate) fn hospital_code(raw: &str) -> Result<String, String> {
    let code = raw.trim().to_ascii_uppercase();
    let allowed = code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    let edges = !code.starts_with('-') && !code.ends_with('-');
    if (2..=20).contains(&code.len()) && allowed && edges {
        Ok(code)
    } else {
        Err(format!(
            "MEDBRAINS_SEED_HOSPITAL_CODE {raw:?} is not a hospital code: use 2 to 20 letters, \
             digits and inner hyphens"
        ))
    }
}

/// Give the first hospital its own number prefixes (UHID `MB-`, invoices `INV-`, tokens `T`, ...).
///
/// The tenants trigger (migration 1214) has already created the default sequences; this replaces
/// their prefixes, inside the transaction that creates the hospital.
pub(crate) async fn seed_first_sequences(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: uuid::Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO sequences (tenant_id, seq_type, prefix, current_val, pad_width) VALUES \
         ($1, 'UHID', 'MB-', 0, 5), \
         ($1, 'INVOICE', 'INV-', 0, 6), \
         ($1, 'OPD_TOKEN', 'T', 0, 3), \
         ($1, 'INDENT', 'IND-', 0, 6), \
         ($1, 'ADVANCE', 'ADV-', 0, 6), \
         ($1, 'CORPORATE_INVOICE', 'CINV-', 0, 6) \
         ON CONFLICT (tenant_id, seq_type) DO UPDATE \
         SET prefix = EXCLUDED.prefix, pad_width = EXCLUDED.pad_width",
    )
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::hospital_code;

    /// A code is upper-cased; one the `tenants` checks would refuse is refused here, by name.
    #[test]
    fn a_hospital_code_follows_the_tenants_rule() {
        assert_eq!(hospital_code(" city-care2 ").as_deref(), Ok("CITY-CARE2"));
        assert_eq!(hospital_code("DEFAULT").as_deref(), Ok("DEFAULT"));
        for bad in [
            "A",
            "-CITY",
            "CITY-",
            "CITY CARE",
            "CITY_CARE",
            "ABCDEFGHIJKLMNOPQRSTU",
        ] {
            assert!(hospital_code(bad).is_err(), "{bad} should be refused");
        }
    }
}
