//! Where a lab analyser's results go once a message is ingested: posted to
//! their order by the lab brick, or, in a server built without it (the `lab`
//! feature, docs/decisions/2026-12-02-brick-cargo-features.md), kept and
//! marked rejected.

use medbrains_server_core::error::AppError;
use uuid::Uuid;

/// What became of a lab analyser's results: the order they posted to (with
/// any not posted), or held for review. Returns (order, status, note).
#[cfg(feature = "lab")]
pub(super) async fn route_lab(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor: (Uuid, Uuid),
    msg_id: Uuid,
    mapped: &serde_json::Value,
) -> Result<(Option<Uuid>, &'static str, Option<String>), AppError> {
    use medbrains_lab::analyser::{Routed, route_analyser_results};
    match route_analyser_results(tx, actor.0, actor.1, mapped, None).await? {
        Routed::Posted {
            order_id,
            posted,
            skipped,
        } => {
            tracing::info!(results = posted, "lab results created from device data");
            let note = (!skipped.is_empty()).then(|| format!("not posted: {}", skipped.join("; ")));
            Ok((Some(order_id), "delivered", note))
        }
        Routed::Held(reason) => {
            tracing::warn!(reason = %reason, "analyser results held for review");
            hold_for_review(tx, actor, msg_id, &reason).await?;
            Ok((None, "needs_review", Some(reason)))
        }
    }
}

/// A server built without the lab brick has no order to post analyser
/// results to: the message is kept and marked rejected, never dropped.
#[cfg(not(feature = "lab"))]
#[expect(
    clippy::unused_async,
    reason = "the same call as the lab-built version"
)]
pub(super) async fn route_lab(
    _tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    _actor: (Uuid, Uuid),
    _msg_id: Uuid,
    _mapped: &serde_json::Value,
) -> Result<(Option<Uuid>, &'static str, Option<String>), AppError> {
    Ok((
        None,
        "rejected",
        Some("this server is built without the lab module".to_owned()),
    ))
}

/// Log that a message's results were held for a technologist, so a held
/// result is never only a status flag on a row.
#[cfg(feature = "lab")]
async fn hold_for_review(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    (tenant_id, actor): (Uuid, Uuid),
    msg_id: Uuid,
    reason: &str,
) -> Result<(), AppError> {
    let values = serde_json::json!({ "reason": reason });
    medbrains_db::audit::AuditLogger::log(
        tx,
        &medbrains_db::audit::AuditEntry {
            tenant_id,
            user_id: Some(actor),
            action: "lab.analyser_results_held",
            entity_type: "device_messages",
            entity_id: Some(msg_id),
            old_values: None,
            new_values: Some(&values),
            ip_address: None,
        },
    )
    .await?;
    Ok(())
}
