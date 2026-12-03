//! Who signed each note on the printed case sheet, in the words the signed
//! prints use: "Signed in MedBrains by Dr …, Reg. no. …" at the hospital's
//! local time (decision 2026-12-02, signatures on prints).
//!
//! The signer and time come from `note_signatures`, the name and council
//! number from the signer's doctor profile. A note signature is a step-up
//! signature, not a key-signed `signed_records` row, so there is nothing a
//! public verify link could check yet and no QR is printed: a QR that checks
//! nothing would claim more than the record holds.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use medbrains_server_core::error::AppError;

/// The latest author signature on one note.
struct SignatureRow {
    id: Uuid,
    note_id: Uuid,
    signed_at: DateTime<Utc>,
    signer_name: Option<String>,
    signer_registration: Option<String>,
}

/// The signature block for each signed note in `note_ids`, by note: the
/// author's latest signature (a revised note is signed again). One query for
/// the whole sheet. `signed_at` is RFC 3339; the renderer adds
/// `signed_at_local` in the hospital's zone, as it does for every signature
/// that carries a `verify_ref`.
///
/// # Errors
/// A database fault.
pub(crate) async fn author_signatures(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    note_ids: &[Uuid],
) -> Result<HashMap<Uuid, Value>, AppError> {
    let rows = sqlx::query_as!(
        SignatureRow,
        r#"SELECT DISTINCT ON (ns.note_id) ns.id, ns.note_id, ns.signed_at,
                  CASE WHEN name.v ~* '^dr\.?\s' OR NOT is_doctor.v THEN name.v
                       ELSE concat_ws(' ', COALESCE(NULLIF(btrim(dp.prefix), ''), 'Dr.'), name.v)
                  END AS signer_name,
                  COALESCE(NULLIF(btrim(dp.mci_number), ''),
                           NULLIF(btrim(dp.state_council_number), ''),
                           NULLIF(btrim(u.medical_registration_number), '')) AS signer_registration
             FROM note_signatures ns
             JOIN users u ON u.id = ns.signer_id
             LEFT JOIN doctor_profiles dp
               ON dp.user_id = ns.signer_id AND dp.tenant_id = ns.tenant_id
              AND dp.deleted_at IS NULL
             CROSS JOIN LATERAL (SELECT btrim(COALESCE(NULLIF(btrim(dp.display_name), ''),
                                                       u.full_name)) AS v) name
             CROSS JOIN LATERAL (SELECT dp.id IS NOT NULL OR u.role = 'doctor' AS v) is_doctor
            WHERE ns.tenant_id = $1 AND ns.note_id = ANY($2) AND ns.mode = 'author'
            ORDER BY ns.note_id, ns.version DESC, ns.signed_at DESC"#,
        tenant_id,
        note_ids,
    )
    .fetch_all(conn)
    .await?;
    let block = |r: SignatureRow| {
        let note_id = r.note_id;
        let printed = json!({
            "signer_name": r.signer_name,
            "signer_registration": r.signer_registration,
            "signed_at": r.signed_at.to_rfc3339(),
            "verify_ref": r.id,
        });
        (note_id, printed)
    };
    Ok(rows.into_iter().map(block).collect())
}
