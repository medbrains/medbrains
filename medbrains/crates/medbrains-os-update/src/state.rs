//! What this machine remembers about updates, in one file on the data disk. Written whole and replaced
//! in one step, so a power cut leaves the old state or the new. Every transition is a plain function
//! here, tested from every starting state.

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::version::Version;

const MAX_FAILED: usize = 8;
/// The most of a health check's reason kept: a list of failed units can be long, and the record is bounded.
const MAX_REASON_CHARS: usize = 600;

/// Where an update has got to.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    /// Nothing under way.
    #[default]
    Idle,
    /// Downloading and checking; nothing has touched the other system partition.
    Fetching,
    /// Writing the other system partition.
    Writing,
    /// Ready in the other partition, waiting for a person or a quiet window.
    Waiting,
    /// Boot file published: the next start, or this one, is the new version on trial.
    Applied,
}

/// The update being worked on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Target {
    /// The version being installed.
    pub version: String,
    /// The floor it declares, applied once it proves good.
    pub min_version: String,
    /// A security fix.
    pub security: bool,
    /// One plain sentence for the screen.
    pub summary: String,
}

/// How an attempt ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Ending {
    /// The new version passed its checks.
    Good,
    /// The new version failed, and the machine went back by itself.
    RolledBack,
    /// A person chose to go back.
    WentBack,
    /// The bundle was refused before anything was written.
    Refused,
    /// A step failed, and the machine stays on what it runs.
    Failed,
    /// A power cut or restart stopped it, and it can be started again.
    Interrupted,
}

/// An attempt's result, for the screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Outcome {
    /// The version it concerned, if known.
    pub version: String,
    /// How it ended.
    pub result: Ending,
    /// The sentence to show.
    pub words: String,
    /// When, in seconds since 1970.
    pub at: u64,
}

/// Everything remembered between runs and across restarts.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    /// Where the current attempt is.
    pub stage: Stage,
    /// The update being worked on.
    pub target: Option<Target>,
    /// Versions below this are refused for good: raised only when a signed update proves good.
    pub floor: Option<String>,
    /// Versions that failed here, so a quiet window can't reboot into the same failure every night.
    pub failed: Vec<String>,
    /// The other partition's version, if a person can go back to it.
    pub previous: Option<String>,
    /// Why a trial boot failed, for the old system to report.
    pub health_reason: Option<String>,
    /// The last attempt's result.
    pub last: Option<Outcome>,
    /// When a signed manifest was last read, so a channel that stops answering shows on the screen.
    pub checked: Option<u64>,
}

impl State {
    /// Reads the state. A file that is absent is a machine that never updated; a damaged one is a
    /// fault, because treating it as empty would forget the anti-rollback floor.
    pub fn load(path: &Path) -> Result<Self, String> {
        match fs::read(path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|e| format!("The update record is damaged: {e}")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(format!("The update record can't be read: {e}")),
        }
    }

    /// Saves the state whole and in one step.
    pub fn save(&self, path: &Path) -> Result<(), String> {
        let text = serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?;
        write_atomically(path, &text).map_err(|e| format!("The update record can't be saved: {e}"))
    }

    /// Records a version that failed, keeping the list bounded.
    pub fn add_failed(&mut self, version: &str) {
        if !self.failed.iter().any(|known| known == version) {
            self.failed.push(version.to_owned());
        }
        if self.failed.len() > MAX_FAILED {
            self.failed.remove(0);
        }
    }

    /// Puts things right at each start, after a power cut or a return to the old system.
    /// `current` is the running version, `on_trial` whether this boot still has to prove itself.
    pub fn reconcile(&mut self, current: &str, on_trial: bool, now: u64) {
        match (self.stage, self.target.clone()) {
            (Stage::Fetching | Stage::Writing, target) => {
                let version = target.map_or_else(String::new, |t| t.version);
                let words =
                    "The update was interrupted, and nothing changed. It can be started again.";
                self.finish(&version, Ending::Interrupted, words, now);
            }
            (Stage::Waiting | Stage::Applied, Some(target)) if target.version == current => {
                // A trial boot waits for its health check. Otherwise it is already blessed.
                self.stage = Stage::Applied;
                if !on_trial {
                    self.mark_good(current, now);
                }
            }
            (Stage::Applied, Some(target)) => self.report_return(&target.version, current, now),
            (Stage::Waiting | Stage::Applied, None) => self.stage = Stage::Idle,
            (Stage::Idle | Stage::Waiting, _) => {}
        }
    }

    /// The machine is back on the old version with the new one applied, so the new one failed.
    fn report_return(&mut self, failed: &str, current: &str, now: u64) {
        let reason = self
            .health_reason
            .take()
            .unwrap_or_else(|| "It did not finish starting.".to_owned());
        self.add_failed(failed);
        let words = format!(
            "Version {failed} did not pass its checks, so the machine went back to {current} by itself. {reason}"
        );
        self.finish(failed, Ending::RolledBack, &words, now);
    }

    /// Records a result without disturbing an update that is already waiting.
    pub fn note(&mut self, version: &str, result: Ending, words: &str, now: u64) {
        self.last = Some(Outcome {
            version: version.to_owned(),
            result,
            words: words.to_owned(),
            at: now,
        });
    }

    /// Ends an attempt with a result.
    pub fn finish(&mut self, version: &str, result: Ending, words: &str, now: u64) {
        self.stage = Stage::Idle;
        self.target = None;
        self.health_reason = None;
        self.note(version, result, words, now);
    }

    /// The running version passed its checks: raise the floor and forget any earlier failure of it.
    pub fn mark_good(&mut self, current: &str, now: u64) {
        let declared = self.target.as_ref().map(|t| t.min_version.clone());
        self.floor = raised_floor(self.floor.as_deref(), declared.as_deref());
        self.failed.retain(|version| version != current);
        let words = format!("Updated to version {current}.");
        self.finish(current, Ending::Good, &words, now);
    }

    /// The running version failed its checks: the old system reports it after the restart.
    pub fn mark_failed_health(&mut self, reason: &str) {
        self.stage = Stage::Applied;
        self.health_reason = Some(reason.chars().take(MAX_REASON_CHARS).collect());
    }
}

/// The higher of two floors; one that doesn't parse can't lower or replace a good one.
fn raised_floor(old: Option<&str>, declared: Option<&str>) -> Option<String> {
    let parse = |text: Option<&str>| text.and_then(Version::parse);
    match (parse(old), parse(declared)) {
        (Some(a), Some(b)) => Some(a.max(b).to_string()),
        (Some(a), None) | (None, Some(a)) => Some(a.to_string()),
        (None, None) => None,
    }
}

/// Replaces `path` in one step, flushing the file and then its folder.
pub fn write_atomically(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let temporary = path.with_extension("tmp");
    let mut file = File::create(&temporary)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    rename_durably(&temporary, path)
}

/// Moves `from` to `to` so the move survives a power cut, on the FAT boot partition too.
///
/// FAT's rename writes the new entry with size 0 and no start cluster; the real ones land only when the moved file
/// itself is written back. Flushing just the folder made that empty entry durable, and a cut left a
/// 0-byte boot file that the loader skipped (#5458). So: the file, then the folder it went to, then the
/// folder it left, which still holds the old entry.
pub fn rename_durably(from: &Path, to: &Path) -> std::io::Result<()> {
    rename_then_sync(from, to, &mut |path| File::open(path)?.sync_all())
}

/// The steps of [`rename_durably`], with the flush passed in so a test can see what is flushed.
fn rename_then_sync(
    from: &Path,
    to: &Path,
    sync: &mut dyn FnMut(&Path) -> std::io::Result<()>,
) -> std::io::Result<()> {
    fs::rename(from, to)?;
    sync(to)?;
    if let Some(went) = to.parent() {
        sync(went)?;
    }
    match from.parent() {
        Some(left) if Some(left) != to.parent() => sync(left),
        _ => Ok(()),
    }
}

/// Flushes the folder holding `path`, so a rename survives a power cut.
pub fn sync_parent(path: &Path) -> std::io::Result<()> {
    match path.parent() {
        Some(parent) => File::open(parent)?.sync_all(),
        None => Ok(()),
    }
}

#[cfg(test)]
#[path = "state_tests.rs"]
mod tests;
