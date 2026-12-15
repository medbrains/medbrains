//! Keep `relation_tuples` in sync when `access_group_members` rows are removed
//! outside the admin group-member endpoint — specifically HR offboarding and
//! SSO membership re-sync (#5309 L-c).

use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// Revoke active `access_group` membership tuples in `relation_tuples` for
/// `user_id` wherever no active (`deleted_at IS NULL`) `access_group_members`
/// row remains, queueing immediate SpiceDB outbox sync.
///
/// # Errors
/// Database failure updating `relation_tuples`.
pub async fn revoke_stale(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    user_id: Uuid,
    revoked_by: Option<Uuid>,
) -> Result<u64, sqlx::Error> {
    let res = sqlx::query(
        "UPDATE relation_tuples rt \
            SET status = 'revoked', \
                revoked_at = now(), \
                revoked_by = COALESCE($4, rt.revoked_by), \
                spicedb_sync_status = 'pending', \
                spicedb_next_attempt_at = now(), \
                spicedb_last_error = NULL \
          WHERE rt.tenant_id = $1 \
            AND rt.object_type = 'access_group' \
            AND rt.relation IN ('editor', 'member') \
            AND rt.subject_type = 'user' \
            AND rt.subject_id = $2 \
            AND rt.status = 'active' \
            AND NOT EXISTS ( \
                SELECT 1 FROM access_group_members m \
                 WHERE m.tenant_id = rt.tenant_id \
                   AND m.group_id = rt.object_id \
                   AND m.user_id = $3 \
                   AND m.deleted_at IS NULL \
            )",
    )
    .bind(tenant_id)
    .bind(user_id.to_string())
    .bind(user_id)
    .bind(revoked_by)
    .execute(&mut **tx)
    .await?;
    Ok(res.rows_affected())
}

/// Remove every `access_group_members` row for `user_id` in `tenant_id` and
/// revoke all corresponding `relation_tuples` atomically inside `tx` (used by
/// HR offboarding so object-level group grants cannot outlive termination).
///
/// # Errors
/// Database failure deleting memberships or revoking relation tuples.
pub async fn revoke_all_for_user(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    user_id: Uuid,
    revoked_by: Option<Uuid>,
) -> Result<u64, sqlx::Error> {
    sqlx::query("DELETE FROM access_group_members WHERE user_id = $1 AND tenant_id = $2")
        .bind(user_id)
        .bind(tenant_id)
        .execute(&mut **tx)
        .await?;
    revoke_stale(tx, tenant_id, user_id, revoked_by).await
}

/// Deactivate an offboarded user's login, revoke refresh tokens, drop every
/// `access_group_members` row, and revoke corresponding `relation_tuples`
/// atomically inside `tx` (#5309 L-c).
///
/// # Errors
/// Database failure updating login, refresh tokens, memberships, or tuples.
pub async fn offboard_user_access(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    user_id: Uuid,
    actor_id: Uuid,
) -> Result<u64, sqlx::Error> {
    sqlx::query(
        "UPDATE users SET is_active = false, perm_version = perm_version + 1, \
         updated_at = now() WHERE id = $1 AND tenant_id = $2",
    )
    .bind(user_id)
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;
    sqlx::query("UPDATE refresh_tokens SET revoked = true WHERE user_id = $1 AND revoked = false")
        .bind(user_id)
        .execute(&mut **tx)
        .await?;
    revoke_all_for_user(tx, tenant_id, user_id, Some(actor_id)).await
}

/// Replace `user_id`'s SSO-sourced `access_group_members` rows with `groups`
/// and revoke any `relation_tuples` for groups the user no longer belongs to
/// (#5309 L-c, L-f).
///
/// Ownership rule: SSO re-sync touches ONLY `source = 'sso'` rows. Active
/// manual rows stay `source = 'manual'` (never flipped to `'sso'`), and
/// soft-deleted manual rows (explicit manual removals) are never revived or
/// reclaimed by a later SSO sign-in.
///
/// # Errors
/// Database failure updating memberships or revoking stale relation tuples.
pub async fn sync_sso_group_memberships(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
    user_id: Uuid,
    groups: &[Uuid],
) -> Result<u64, sqlx::Error> {
    sqlx::query(
        "DELETE FROM access_group_members WHERE user_id = $1 AND tenant_id = $2 AND source = 'sso'",
    )
    .bind(user_id)
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;
    sqlx::query(
        "INSERT INTO access_group_members (group_id, user_id, tenant_id, source) \
         SELECT g, $2, $3, 'sso' FROM unnest($1::uuid[]) AS g \
         ON CONFLICT (group_id, user_id) DO UPDATE SET \
           deleted_at = NULL, deleted_by = NULL, delete_reason = NULL \
         WHERE access_group_members.source = 'sso'",
    )
    .bind(groups)
    .bind(user_id)
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;
    revoke_stale(tx, tenant_id, user_id, None).await
}
