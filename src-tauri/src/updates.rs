//! A new version of the Mac app: looked for on GitHub Releases a moment after launch and then daily
//! (unless turned off in Settings, on this device), or when asked, and installed when the user says.
//! What may happen when, and what the windows are told, is friends-core's `updates::Updates`; this
//! only looks, downloads and installs, and tells the windows.
//!
//! The one request is for the latest release's `latest.json` (the release workflow publishes it);
//! it sends nothing about the user or their list. An update installs only when signed with the
//! app's own key (`plugins.updater.pubkey` in tauri.conf.json), then the app restarts into it.

use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use friends_core::updates::{is_update_key, LookFailed, NotNow, UpdateView, Updates as Rules};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// Sent to every window when what's known about a new version changes, with the new `UpdateView`.
pub const UPDATE_CHANGED: &str = "update-changed";

/// How long after launch the first look waits (the app has just opened: it can wait).
const FIRST_LOOK: Duration = Duration::from_secs(20);
/// How often it wakes to see whether a look is due, by the clock on the wall (turning the setting
/// back on wakes it at once). Often, since this timer stops while the Mac sleeps.
const WAKE_EVERY: Duration = Duration::from_secs(5 * 60);
/// How long a look, or a download, may take before it gives up (a connection that never answers).
const LOOK_TIMEOUT: Duration = Duration::from_secs(60);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(15 * 60);

#[derive(Default)]
struct State {
    rules: Rules,
    /// The new version to install, as the last look found it.
    update: Option<Update>,
    /// Wakes the thread that looks.
    wake: Option<Sender<()>>,
}

/// Managed on the builder, so a window that asks before `start` gets an answer (not ready yet:
/// no version, can't update).
#[derive(Default)]
pub struct Updates(Mutex<State>);

fn lock(app: &AppHandle) -> MutexGuard<'_, State> {
    app.state::<Updates>()
        .inner()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// Changes the state under the lock, then tells the windows (when it did change).
fn change<T>(app: &AppHandle, f: impl FnOnce(&mut State) -> T) -> T {
    let (out, view) = {
        let mut state = lock(app);
        let before = state.rules.view().seq;
        let out = f(&mut state);
        let view = state.rules.view();
        (out, (view.seq != before).then(|| view.clone()))
    };
    if let Some(view) = view {
        let _ = app.emit(UPDATE_CHANGED, &view);
    }
    out
}

/// Whether this build can take updates: a release build (a debug one would replace itself with a
/// release, or the .app around it) whose public key is a real one (see `is_update_key`).
fn can_update(app: &AppHandle) -> bool {
    !cfg!(debug_assertions)
        && app
            .config()
            .plugins
            .0
            .get("updater")
            .and_then(|u| u.get("pubkey"))
            .and_then(|k| k.as_str())
            .is_some_and(is_update_key)
}

/// Wakes the thread that looks (the setting was turned back on: it looks now if one is due).
pub fn nudge(app: &AppHandle) {
    if let Some(tx) = &lock(app).wake {
        let _ = tx.send(());
    }
}

/// At launch: tells the windows this version, and starts looking now and then while the setting
/// allows.
pub fn start(app: &AppHandle) {
    let can = can_update(app);
    let version = app.package_info().version.to_string();
    change(app, |s| s.rules = Rules::new(&version, can));
    if !can {
        return;
    }
    let (tx, rx) = channel();
    lock(app).wake = Some(tx);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_LOOK);
        loop {
            let allowed = app
                .try_state::<crate::State>()
                .is_some_and(|s| crate::lock(&s).data().check_updates);
            if allowed && lock(&app).rules.due(friends_core::now_ms()) {
                // A look that panics (a bug in the updater) mustn't end the daily looks.
                let looked = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                    tauri::async_runtime::block_on(look(&app));
                }));
                if looked.is_err() {
                    eprintln!("friends: a look for a new version failed unexpectedly");
                }
            }
            // Until it's time to see again, or the setting is turned back on.
            let _ = rx.recv_timeout(WAKE_EVERY);
        }
    });
}

/// Lets go of a look that never finished (it panicked), so looks go on: this one only (a look that
/// finished, or a newer one, is left as it is).
struct Looking<'a>(&'a AppHandle, u64);

impl Drop for Looking<'_> {
    fn drop(&mut self) {
        if std::thread::panicking() {
            change(self.0, |s| s.rules.look_abandoned(self.1));
        }
    }
}

/// Looks for a newer version once (unless a look or an install runs).
async fn look(app: &AppHandle) -> UpdateView {
    let Some(id) = change(app, |s| s.rules.start_look(friends_core::now_ms())) else {
        return lock(app).rules.view().clone();
    };
    let _looking = Looking(app, id);
    let found = match app.updater_builder().timeout(LOOK_TIMEOUT).build() {
        Ok(updater) => updater.check().await,
        Err(e) => Err(e),
    };
    change(app, |s| {
        let now = friends_core::now_ms();
        match found {
            Ok(found) => {
                // The update to install goes with the version shown, or not at all.
                let version = found.as_ref().map(|u| u.version.clone());
                if s.rules.look_done(id, Ok(version), now) {
                    s.update = found;
                }
            }
            Err(e) => {
                eprintln!("friends: couldn't look for a new version ({e})");
                // No good answer from GitHub (offline, a Wi-Fi sign-in page, GitHub busy or
                // refusing): "can't reach"; only an answer it can't use (no update for this Mac,
                // say) is "can't read".
                let offline = matches!(
                    e,
                    Error::Reqwest(_) | Error::Network(_) | Error::ReleaseNotFound
                );
                let why = if offline {
                    LookFailed::Offline
                } else {
                    LookFailed::Unreadable
                };
                s.rules.look_done(id, Err(why), now);
            }
        }
        s.rules.view().clone()
    })
}

/// Turns the daily look on or off, on this device (the core keeps it: the answer is the new view, as
/// for any command), and wakes the thread that looks when it's turned on.
#[tauri::command]
pub async fn set_check_updates(
    app: AppHandle,
    on: bool,
) -> Result<friends_core::api::Answer, friends_core::api::ApiError> {
    let answer = crate::call(
        app.clone(),
        "set_check_updates".into(),
        serde_json::json!({ "on": on }),
    )
    .await?;
    if on {
        nudge(&app);
    }
    Ok(answer)
}

/// What's known about a new version.
#[tauri::command]
pub fn update_status(app: AppHandle) -> UpdateView {
    lock(&app).rules.view().clone()
}

/// Looks for a new version now (Settings' "Check Now").
#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<UpdateView, String> {
    if !lock(&app).rules.view().can_update {
        return Err("This copy of Friendship Reminder can't update itself.".into());
    }
    Ok(look(&app).await)
}

/// Downloads and installs the new version, then restarts into it.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    let started = change(&app, |s| {
        s.rules
            .start_install()
            .map(|()| s.update.clone())
            .map_err(|why| why.message())
    });
    let mut update = match started {
        Ok(Some(update)) => update,
        // (A version found always comes with its update; just in case.)
        Ok(None) => {
            let say = NotNow::NothingToInstall.message().unwrap_or_default();
            change(&app, |s| s.rules.install_failed(say));
            return Err(say.into());
        }
        // A second press while installing: nothing to say.
        Err(None) => return Ok(()),
        Err(Some(say)) => return Err(say.into()),
    };
    // The download takes longer than the look, but not forever (a connection that never answers).
    update.timeout = Some(DOWNLOAD_TIMEOUT);
    // Downloaded while the app runs on; unpacked and swapped in off the async threads (it's file
    // work that blocks).
    let installed = match update.download(|_, _| {}, || {}).await {
        Ok(bytes) => tauri::async_runtime::spawn_blocking(move || update.install(bytes))
            .await
            .unwrap_or_else(|e| Err(Error::Io(std::io::Error::other(e.to_string())))),
        Err(e) => Err(e),
    };
    match installed {
        Ok(()) => app.restart(),
        Err(e) => {
            let say = crate::plain(
                "Couldn't install the new version. Try again, or download it from the website.",
                e,
            );
            change(&app, |s| s.rules.install_failed(&say));
            Err(say)
        }
    }
}
