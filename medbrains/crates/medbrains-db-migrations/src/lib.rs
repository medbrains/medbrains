//! Embedded SQL migrations, held apart from `medbrains-db` on purpose.
//!
//! `sqlx::migrate!` reads the migration directory at **compile time**, so
//! whichever crate holds it must recompile whenever a `.sql` file is added.
//! That crate used to be `medbrains-db`, which 109 other crates depend on.
//!
//! Measured over six months: `medbrains-db` saw 1,145 edits, of which
//! **854 were migrations and 21 were Rust**. Every one of those 854 SQL
//! files rebuilt 991 lines of unchanged Rust and 109 crates behind it —
//! 69% of the workspace's total rebuild cost, for changes that touched no
//! code at all.
//!
//! Here, a new migration rebuilds this crate and `medbrains-server`. Two
//! crates instead of 110.
//!
//! **Keep this crate's dependency list empty and keep its dependents few.**
//! Anything that depends on it inherits a rebuild on every migration, which
//! is the exact cost this split exists to remove. Import it only where
//! migrations are actually executed.

#[cfg(feature = "testing")]
pub mod testing;

/// The embedded migrations, embedded once for every caller in this crate.
static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("src/migrations");

/// Run the embedded migrations against `pool`.
///
/// Returns `MigrateError` rather than `medbrains-db`'s `DbError`: depending
/// on that crate for an error type would re-couple the two and undo the
/// point of the split.
///
/// The migrations run on a connection of their own, closed after and never
/// handed back to `pool`: migration 0001 is a dump that `SET`s `row_security =
/// off` for its session, and a pooled connection carrying that fails every
/// later query row level security applies to ("query would be affected by
/// row-level security policy"). Which caller drew it depended on who happened
/// to migrate a fresh database first.
#[optimize(size)]
pub async fn run(pool: &sqlx::PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    let mut conn = pool.acquire().await?.detach();
    let migrated = MIGRATOR.run(&mut conn).await;
    // A failed close still drops the socket; the migrations' outcome is the answer.
    let _ = sqlx::Connection::close(conn).await;
    migrated?;
    tracing::info!("Database migrations applied");
    Ok(())
}

/// How many embedded migrations `pool`'s database has not applied — for the
/// startup checks, which report rather than migrate.
///
/// # Errors
/// The database could not be read.
#[optimize(size)]
pub async fn pending(pool: &sqlx::PgPool) -> Result<usize, sqlx::Error> {
    let exists: bool = sqlx::query_scalar("SELECT to_regclass('_sqlx_migrations') IS NOT NULL")
        .fetch_one(pool)
        .await?;
    let applied: Vec<i64> = if exists {
        sqlx::query_scalar("SELECT version FROM _sqlx_migrations WHERE success")
            .fetch_all(pool)
            .await?
    } else {
        Vec::new()
    };
    let applied: std::collections::HashSet<i64> = applied.into_iter().collect();
    Ok(MIGRATOR
        .iter()
        .filter(|m| !applied.contains(&m.version))
        .count())
}
