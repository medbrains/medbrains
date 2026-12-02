//! Print-data crate — read-only endpoints that assemble print/PDF payloads.
//! Foundation coupling (server-core + medbrains-core::print_data types); clinical
//! adds authz_patient + events (workflow); several use the signed_documents helper.

pub mod academic;
pub mod admin;
mod amount_words;
pub mod billing;
pub mod bme;
pub mod clinical;
pub mod consent;
pub mod crossmatch;
pub mod general;
pub mod gst_invoice;
pub mod hr;
pub mod medicolegal;
pub mod mrd;
pub mod nabh_quality_report;
pub mod opd_card;
pub mod pcpndt_form_f;
pub mod quality;
pub mod regulatory;
pub mod surgical;

use medbrains_server_core::error::AppError;

/// Print in the hospital's own zone, not the server's.
///
/// A death recorded at 01:30 IST is a death on the previous UTC day; a legal
/// document that prints it in UTC is five and a half hours and one date wrong.
/// Sets the transaction's `TimeZone` to `tenants.timezone`, so SQL-side
/// `::date`, `::text` and `to_char` read local time, and returns the zone's
/// offset for timestamps formatted in Rust. Transaction-local: it ends with the
/// transaction and never reaches the next borrower of the connection.
///
/// An unknown zone name fails the print rather than falling back to UTC — a
/// wrong time on a legal document is worse than no document.
pub async fn set_print_timezone(
    conn: &mut sqlx::PgConnection,
    tenant_id: &uuid::Uuid,
) -> Result<chrono::FixedOffset, AppError> {
    // ponytail: one offset, taken now, for every timestamp on the page — exact
    // for zones without daylight saving (all tenants today). A DST tenant needs
    // chrono-tz and a per-timestamp conversion.
    let (_, offset_secs): (String, i32) = sqlx::query_as(
        "SELECT set_config('TimeZone', z.tz, true), \
           EXTRACT(EPOCH FROM (now() AT TIME ZONE z.tz) - (now() AT TIME ZONE 'UTC'))::int \
         FROM (SELECT COALESCE((SELECT timezone FROM tenants WHERE id = $1), 'UTC') AS tz) z",
    )
    .bind(tenant_id)
    .fetch_one(conn)
    .await?;
    chrono::FixedOffset::east_opt(offset_secs)
        .ok_or_else(|| AppError::Internal(format!("timezone offset out of range: {offset_secs}s")))
}

/// How deep a print context is searched for signatures; payloads nest two or three levels.
const SIGNATURE_DEPTH: usize = 6;

/// Put the hospital's local time on a rendered document and return its "generated" time.
///
/// Every signature in `context` (an object with `verify_ref` and an RFC 3339 `signed_at`) gets
/// `signed_at_local`, e.g. "12 Jun 2026, 15:00 IST", which the templates print in place of
/// UTC. The zone's abbreviation comes from PostgreSQL once the transaction's zone is set, so
/// it leaves the transaction in the tenant's zone, as [`set_print_timezone`] does.
///
/// # Errors
/// A database error, or a tenant zone PostgreSQL does not know (see [`set_print_timezone`]).
pub async fn stamp_print_times(
    conn: &mut sqlx::PgConnection,
    tenant_id: &uuid::Uuid,
    context: &mut serde_json::Value,
) -> Result<String, AppError> {
    // ponytail: two round trips; fold into set_print_timezone if a print path gets hot.
    let offset = set_print_timezone(&mut *conn, tenant_id).await?;
    let zone = sqlx::query_scalar!(r#"SELECT to_char(now(), 'TZ') AS "zone!""#)
        .fetch_one(conn)
        .await?;
    localise_signatures(context, offset, &zone, 0);
    Ok(local_time(chrono::Utc::now().fixed_offset(), offset, &zone))
}

/// `at` in the hospital's zone, as a print shows it: "12 Jun 2026, 15:00 IST".
fn local_time(
    at: chrono::DateTime<chrono::FixedOffset>,
    offset: chrono::FixedOffset,
    zone: &str,
) -> String {
    format!(
        "{} {zone}",
        at.with_timezone(&offset).format("%d %b %Y, %H:%M")
    )
}

/// Add `signed_at_local` to each signature under `value`, at most [`SIGNATURE_DEPTH`] down.
fn localise_signatures(
    value: &mut serde_json::Value,
    offset: chrono::FixedOffset,
    zone: &str,
    depth: usize,
) {
    if depth > SIGNATURE_DEPTH {
        return;
    }
    let children: Vec<&mut serde_json::Value> = match value {
        serde_json::Value::Array(items) => items.iter_mut().collect(),
        serde_json::Value::Object(obj) => {
            let at = obj.get("signed_at").and_then(serde_json::Value::as_str);
            if obj.contains_key("verify_ref")
                && let Some(at) = at.and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
            {
                let local = local_time(at, offset, zone);
                obj.insert("signed_at_local".to_owned(), serde_json::json!(local));
            }
            obj.values_mut().collect()
        }
        _ => return,
    };
    for child in children {
        localise_signatures(child, offset, zone, depth + 1);
    }
}

#[cfg(test)]
mod tests {
    use super::{local_time, localise_signatures};

    /// A signature prints in the hospital's zone with the zone named; a value
    /// that is not a signature (no `verify_ref`) is left alone.
    #[test]
    fn signatures_print_in_the_hospitals_zone() -> Result<(), &'static str> {
        let ist = chrono::FixedOffset::east_opt(5 * 3600 + 1800).ok_or("offset")?;
        let mut ctx = serde_json::json!({
            "signature": { "verify_ref": "r", "signed_at": "2026-06-12T09:30:00+00:00" },
            "lab": { "signatures": [{ "verify_ref": "r", "signed_at": "2026-06-12T20:00:00Z" }] },
            "visit": { "signed_at": "2026-06-12T09:30:00+00:00" },
        });
        localise_signatures(&mut ctx, ist, "IST", 0);
        assert_eq!(
            ctx["signature"]["signed_at_local"],
            "12 Jun 2026, 15:00 IST"
        );
        assert_eq!(
            ctx["lab"]["signatures"][0]["signed_at_local"],
            "13 Jun 2026, 01:30 IST"
        );
        assert!(ctx["visit"].get("signed_at_local").is_none());
        Ok(())
    }

    /// The "Generated" footer is the hospital's wall clock, zone named, not UTC.
    #[test]
    fn footer_time_is_local() -> Result<(), &'static str> {
        let ist = chrono::FixedOffset::east_opt(5 * 3600 + 1800).ok_or("offset")?;
        let at = chrono::DateTime::parse_from_rfc3339("2026-10-11T20:00:00Z").map_err(|_| "at")?;
        assert_eq!(local_time(at, ist, "IST"), "12 Oct 2026, 01:30 IST");
        Ok(())
    }
}
