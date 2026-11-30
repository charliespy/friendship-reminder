//! When the Mac app looks for a new version of itself, what it shows about it, and whether a copy
//! can update itself at all (the shell's updates.rs does the looking and installing).

use base64::Engine as _;

/// How long after a look that heard back the next one is due, in milliseconds: a day.
pub const LOOK_EVERY_MS: i64 = 24 * 60 * 60 * 1000;
/// How long after a look that didn't hear back (offline, say) it tries again: an hour.
pub const RETRY_AFTER_MS: i64 = 60 * 60 * 1000;

/// Whether it's time to look, from when a look last heard back (`heard`) and when one was last
/// tried (`tried`), heard back or not, by the clock on the wall (milliseconds since 1970).
/// A time "ahead" of `now` means the clock was set back: that counts as long ago.
pub fn look_due(heard: Option<i64>, tried: Option<i64>, now: i64) -> bool {
    let since = |t: i64| if t > now { i64::MAX } else { now - t };
    let stale = heard.is_none_or(|t| since(t) >= LOOK_EVERY_MS);
    let rested = tried.is_none_or(|t| since(t) >= RETRY_AFTER_MS);
    stale && rested
}

/// Whether `pubkey` (`plugins.updater.pubkey`) is a real key: a base64-encoded minisign public
/// key, whose second line is "Ed", the key's 8-byte id and the 32-byte key. A build without one (a
/// placeholder before the key was made) could only find versions it can't install.
pub fn is_update_key(pubkey: &str) -> bool {
    let engine = base64::engine::general_purpose::STANDARD;
    let Ok(file) = engine.decode(pubkey.trim()) else {
        return false;
    };
    let Ok(file) = String::from_utf8(file) else {
        return false;
    };
    let mut lines = file.lines();
    let comment = lines.next().unwrap_or("");
    let key = lines.next().and_then(|l| engine.decode(l.trim()).ok());
    comment.starts_with("untrusted comment:")
        && key.is_some_and(|k| k.len() == 42 && k.starts_with(b"Ed"))
}

/// What the windows show about a new version of the Mac app.
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateView {
    /// Goes up with every change, so a window keeps the newest of what it hears.
    pub seq: u64,
    /// This version.
    pub current: String,
    /// This copy can update itself (a release build with the app's key).
    pub can_update: bool,
    /// A newer version ready to install.
    pub available: Option<String>,
    /// Looking now.
    pub checking: bool,
    /// Downloading and installing now (the app restarts after).
    pub installing: bool,
    /// When it last looked and heard back, in milliseconds since 1970.
    pub last_checked: Option<i64>,
    /// Why the last look didn't work (it tries again later).
    pub error: Option<String>,
    /// Why the last install didn't work, until the next look.
    pub install_error: Option<String>,
}

/// Why a look didn't work.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LookFailed {
    /// No answer (offline, a connection that never answers).
    Offline,
    /// An answer it couldn't read (a release without the update, say).
    Unreadable,
}

/// Why an install can't start now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotNow {
    /// One is running already.
    Installing,
    /// A look running now may find another version (or none).
    Looking,
    /// No new version (yet).
    NothingToInstall,
}

impl NotNow {
    /// What to tell the user (none for a second press while installing).
    pub fn message(self) -> Option<&'static str> {
        match self {
            NotNow::Installing => None,
            NotNow::Looking => Some("Still looking for a new version. Try again in a moment."),
            NotNow::NothingToInstall => Some("There's no new version to install. Check again."),
        }
    }
}

/// Looking for and installing a new version, one thing at a time: no look while one runs or while
/// installing, no install while looking. Every change numbers the view (`seq`).
#[derive(Debug, Default)]
pub struct Updates {
    view: UpdateView,
    /// When it last tried to look, heard back or not.
    tried: Option<i64>,
    /// The look running now (each gets its own number), so a late one changes nothing.
    looking: Option<u64>,
    last_look: u64,
}

impl Updates {
    pub fn new(current: &str, can_update: bool) -> Self {
        let mut u = Updates::default();
        u.view.current = current.to_string();
        u.view.can_update = can_update;
        u.changed();
        u
    }

    pub fn view(&self) -> &UpdateView {
        &self.view
    }

    /// Whether the regular look is due (see `look_due`).
    pub fn due(&self, now: i64) -> bool {
        look_due(self.view.last_checked, self.tried, now)
    }

    fn changed(&mut self) {
        self.view.seq += 1;
    }

    /// Numbers changes on from `seq` (the windows keep only views newer than what they've seen).
    pub fn continue_from(&mut self, seq: u64) {
        self.view.seq = self.view.seq.max(seq);
        self.changed();
    }

    /// Starts a look, unless one runs or an install does: its number, for `look_done`.
    pub fn start_look(&mut self, now: i64) -> Option<u64> {
        if self.view.checking || self.view.installing {
            return None;
        }
        self.last_look += 1;
        self.looking = Some(self.last_look);
        self.view.checking = true;
        self.view.error = None;
        self.view.install_error = None;
        self.tried = Some(now);
        self.changed();
        Some(self.last_look)
    }

    /// Look `look` heard back with the newest version (or none newer), or didn't. Whether its answer
    /// counts: not when it's no longer the look running now (it was let go of).
    pub fn look_done(
        &mut self,
        look: u64,
        found: Result<Option<String>, LookFailed>,
        now: i64,
    ) -> bool {
        if self.looking != Some(look) {
            return false;
        }
        self.looking = None;
        self.view.checking = false;
        match found {
            Ok(version) => {
                self.view.last_checked = Some(now);
                self.view.available = version;
            }
            Err(LookFailed::Offline) => {
                self.view.error = Some(
                    "Couldn't reach GitHub to look for a new version. Check your internet connection; it tries again later."
                        .into(),
                );
            }
            Err(LookFailed::Unreadable) => {
                self.view.error = Some(
                    "Couldn't read the latest version from GitHub. It tries again later; new versions are also on the website."
                        .into(),
                );
            }
        }
        self.changed();
        true
    }

    /// Look `look` never finished (it panicked): let go of it, so looks go on. (Nothing, once it
    /// finished or another look started.)
    pub fn look_abandoned(&mut self, look: u64) {
        if self.looking == Some(look) {
            self.looking = None;
            self.view.checking = false;
            self.changed();
        }
    }

    /// Starts installing the version found.
    pub fn start_install(&mut self) -> Result<(), NotNow> {
        if self.view.installing {
            return Err(NotNow::Installing);
        }
        if self.view.checking {
            return Err(NotNow::Looking);
        }
        if self.view.available.is_none() {
            return Err(NotNow::NothingToInstall);
        }
        self.view.installing = true;
        self.view.install_error = None;
        self.changed();
        Ok(())
    }

    /// The install didn't work: every window says so, until the next look.
    pub fn install_failed(&mut self, message: &str) {
        self.view.installing = false;
        self.view.install_error = Some(message.to_string());
        self.changed();
    }
}
