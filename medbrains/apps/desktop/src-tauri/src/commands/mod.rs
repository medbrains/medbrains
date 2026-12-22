// Command handlers exposed to the desktop's pages via tauri::invoke. The
// desktop is a thin shell: these only choose and remember the hospital server;
// all real business logic stays in medbrains-server.

mod binding;
pub(crate) mod livedb_sync;
pub(crate) mod server;
pub(crate) mod standalone;
#[cfg(test)]
mod standalone_tests;
pub(crate) mod sync;
