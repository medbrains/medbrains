// Command handlers exposed to the desktop's pages via tauri::invoke. The
// desktop is a thin shell: these only choose and remember the hospital server;
// all real business logic stays in medbrains-server.

mod binding;
pub(crate) mod livedb_sync;
#[allow(
    dead_code,
    reason = "wired by reconnect_sync commands in the immediate follow-up PR"
)]
pub(crate) mod local_backups;
#[allow(
    dead_code,
    reason = "wired by reconnect_sync in the immediate follow-up PR"
)]
pub(crate) mod outbox_store;
#[cfg(test)]
mod outbox_store_tests;
#[cfg(test)]
mod reconnect_sync_tests;
pub(crate) mod server;
pub(crate) mod standalone;
#[cfg(test)]
mod standalone_tests;
pub(crate) mod sync;
