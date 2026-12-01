//! Checking for a new version of the Mac app: a setting on this device only.

use std::fs;

use chrono::NaiveDate;
use friends_core::api::App;
use friends_core::store::Store;
use serde_json::json;

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 8, 19).unwrap()
}

const OWNER: &str = "11111111-1111-1111-1111-111111111111";

#[test]
fn checking_for_updates_is_on_unless_turned_off_on_this_device() {
    let dir = std::env::temp_dir().join(format!("friends-updates-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("friends.json");
    let mut app = App::open(Store::new(&path)).unwrap();
    let on = |v: &friends_core::api::View| serde_json::to_value(v).unwrap()["checkUpdates"].clone();
    assert_eq!(on(&app.view(today())), true);

    let sent = app.sync_start(OWNER).unwrap();
    app.sync_pushed(&sent).unwrap();
    let view = app
        .call("set_check_updates", json!({"on": false}), today())
        .unwrap();
    assert_eq!(on(&view), false);
    // This device's choice: nothing for the account.
    assert!(!app.has_unsynced());

    // Kept across a restart.
    let app = App::open(Store::new(&path)).unwrap();
    assert_eq!(on(&app.view(today())), false);
    assert!(!app.data().check_updates);
}

#[test]
fn a_file_from_before_the_setting_checks_for_updates() {
    let data: friends_core::model::Data = serde_json::from_value(json!({"version": 3})).unwrap();
    assert!(data.check_updates);
}

#[test]
fn the_mac_looks_for_a_new_version_daily_and_tries_again_soon_after_a_failed_look() {
    use friends_core::updates::look_due;
    const HOUR: i64 = 60 * 60 * 1000;
    let now = 100 * 24 * HOUR;
    // Never looked: now.
    assert!(look_due(None, None, now));
    // Heard back an hour ago: not yet; a day ago: yes.
    assert!(!look_due(Some(now - HOUR), Some(now - HOUR), now));
    assert!(look_due(Some(now - 24 * HOUR), Some(now - 24 * HOUR), now));
    // The last look didn't hear back (offline): again an hour after it, not a day.
    assert!(!look_due(Some(now - 30 * HOUR), Some(now - HOUR / 2), now));
    assert!(look_due(Some(now - 30 * HOUR), Some(now - HOUR), now));
    assert!(look_due(None, Some(now - HOUR), now));
}

#[test]
fn a_clock_set_back_doesn_t_stop_the_looks() {
    use friends_core::updates::look_due;
    const HOUR: i64 = 60 * 60 * 1000;
    let now = 100 * 24 * HOUR;
    // The last look seems a day in the future: the clock went back. Look now.
    assert!(look_due(Some(now + 24 * HOUR), Some(now + 24 * HOUR), now));
}

#[test]
fn only_a_real_key_lets_a_copy_update_itself() {
    use base64::Engine as _;
    use friends_core::updates::is_update_key;
    let b64 = |bytes: &[u8]| base64::engine::general_purpose::STANDARD.encode(bytes);
    // A minisign public key, base64-encoded as Tauri keeps it: "Ed", an 8-byte id, a 32-byte key.
    let payload = [b"Ed".as_slice(), &[1; 8], &[7; 32]].concat();
    let file = format!(
        "untrusted comment: minisign public key: 0101010101010101\n{}\n",
        b64(&payload)
    );
    assert!(is_update_key(&b64(file.as_bytes())));
    assert!(!is_update_key(
        "REPLACE-WITH-THE-OUTPUT-OF-scripts/updater-key.sh"
    ));
    assert!(!is_update_key(&b64(b"untrusted comment: nothing\nAAAA\n")));
    assert!(!is_update_key(""));
}

#[test]
fn one_look_at_a_time_none_while_installing_and_every_change_numbered() {
    use friends_core::updates::{LookFailed, Updates};
    let mut u = Updates::new("0.5.0", true);
    let first = u.view().seq;
    let look = u.start_look(1_000).unwrap();
    assert!(u.view().checking);
    assert!(u.view().seq > first);
    // A second look while one runs: refused.
    assert!(u.start_look(1_001).is_none());
    u.look_done(look, Ok(Some("0.6.0".into())), 2_000);
    assert_eq!(u.view().available.as_deref(), Some("0.6.0"));
    assert_eq!(u.view().last_checked, Some(2_000));
    assert!(!u.view().checking);

    // Installing: no look meanwhile, and a failure shows to every window, until the next look.
    u.start_install().unwrap();
    assert!(u.start_look(3_000).is_none());
    assert_eq!(
        u.start_install(),
        Err(friends_core::updates::NotNow::Installing)
    );
    u.install_failed("Couldn't install the new version.");
    assert_eq!(
        u.view().install_error.as_deref(),
        Some("Couldn't install the new version.")
    );
    let look = u.start_look(4_000).unwrap();
    assert!(u.view().install_error.is_none());
    // Offline: says so, keeps the version it found before.
    u.look_done(look, Err(LookFailed::Offline), 5_000);
    assert!(u
        .view()
        .error
        .as_deref()
        .unwrap()
        .contains("internet connection"));
    assert_eq!(u.view().available.as_deref(), Some("0.6.0"));
    assert_eq!(u.view().last_checked, Some(2_000));
}

#[test]
fn installing_waits_for_a_look_and_needs_a_version() {
    use friends_core::updates::{NotNow, Updates};
    let mut u = Updates::new("0.5.0", true);
    assert_eq!(u.start_install(), Err(NotNow::NothingToInstall));
    let look = u.start_look(1).unwrap();
    assert_eq!(u.start_install(), Err(NotNow::Looking));
    // A look that never finished (it panicked): let go, so looks go on.
    u.look_abandoned(look);
    assert!(!u.view().checking);
    let second = u.start_look(2).unwrap();
    // The first look, finishing late, or let go of late, changes nothing about the second.
    u.look_done(look, Ok(Some("9.9.9".into())), 3);
    u.look_abandoned(look);
    assert!(u.view().checking);
    assert!(u.view().available.is_none());
    u.look_done(second, Ok(None), 4);
    assert!(!u.view().checking);
}

#[test]
fn numbering_goes_on_from_where_it_was() {
    use friends_core::updates::Updates;
    let mut u = Updates::new("0.5.0", true);
    u.continue_from(40);
    assert!(u.view().seq > 40);
}

#[test]
fn a_key_line_that_isn_t_a_minisign_key_is_refused() {
    use base64::Engine as _;
    use friends_core::updates::is_update_key;
    let b64 = |bytes: &[u8]| base64::engine::general_purpose::STANDARD.encode(bytes);
    let key_file = |payload: &[u8]| {
        b64(format!(
            "untrusted comment: minisign public key: 0101010101010101\n{}\n",
            b64(payload)
        )
        .as_bytes())
    };
    // The right comment line, but a key a byte short, or one that isn't an Ed25519 key.
    assert!(!is_update_key(&key_file(
        &[b"Ed".as_slice(), &[1; 8], &[7; 31]].concat()
    )));
    assert!(!is_update_key(&key_file(
        &[b"XX".as_slice(), &[1; 8], &[7; 32]].concat()
    )));
    // A real key under a first line that isn't minisign's comment line.
    let payload = [b"Ed".as_slice(), &[1; 8], &[7; 32]].concat();
    assert!(!is_update_key(&b64(format!(
        "minisign public key\n{}\n",
        b64(&payload)
    )
    .as_bytes())));
}

#[test]
fn an_answer_it_can_t_read_says_so_and_keeps_what_it_knew() {
    use friends_core::updates::{LookFailed, Updates};
    const HOUR: i64 = 60 * 60 * 1000;
    const DAY: i64 = 24 * HOUR;
    let mut u = Updates::new("0.5.0", true);
    let look = u.start_look(DAY).unwrap();
    assert!(u.look_done(look, Ok(Some("0.6.0".into())), DAY));

    // A day later, an answer it can't read.
    assert!(u.due(2 * DAY));
    let look = u.start_look(2 * DAY).unwrap();
    assert!(u.look_done(look, Err(LookFailed::Unreadable), 2 * DAY));
    let error = u.view().error.as_deref().unwrap();
    assert!(error.contains("Couldn't read the latest version"));
    assert!(!error.contains("internet connection"));
    assert!(!u.view().checking);
    assert_eq!(u.view().available.as_deref(), Some("0.6.0"));
    assert_eq!(u.view().last_checked, Some(DAY));
    // No answer it could use, so `last_checked` stays put and it tries again an hour after this
    // look, not a day.
    assert!(!u.due(2 * DAY + HOUR / 2));
    assert!(u.due(2 * DAY + HOUR));

    // The next look clears the error.
    u.start_look(2 * DAY + HOUR).unwrap();
    assert!(u.view().error.is_none());
}

#[test]
fn a_look_that_finds_nothing_newer_lets_go_of_the_version_found_before() {
    use friends_core::updates::{NotNow, Updates};
    let mut u = Updates::new("0.5.0", true);
    let look = u.start_look(1_000).unwrap();
    u.look_done(look, Ok(Some("0.6.0".into())), 2_000);
    assert_eq!(u.view().available.as_deref(), Some("0.6.0"));

    // GitHub no longer lists a newer version: nothing to offer, nothing to install.
    let look = u.start_look(3_000).unwrap();
    u.look_done(look, Ok(None), 4_000);
    assert!(u.view().available.is_none());
    assert_eq!(u.view().last_checked, Some(4_000));
    assert!(u.view().error.is_none());
    assert_eq!(u.start_install(), Err(NotNow::NothingToInstall));
}

#[test]
fn only_the_look_running_now_counts() {
    use friends_core::updates::Updates;
    let mut u = Updates::new("0.5.0", true);
    let first = u.start_look(1).unwrap();
    u.look_abandoned(first);
    let second = u.start_look(2).unwrap();
    assert_ne!(first, second);
    let seq = u.view().seq;
    // The first look, finishing late: doesn't count, changes nothing, not even the numbering.
    assert!(!u.look_done(first, Ok(Some("9.9.9".into())), 3));
    assert_eq!(u.view().seq, seq);
    // The look running now counts, once.
    assert!(u.look_done(second, Ok(None), 4));
    assert!(!u.look_done(second, Ok(Some("9.9.9".into())), 5));
    assert!(u.view().available.is_none());
}

#[test]
fn an_install_that_can_t_start_says_why_except_to_a_second_press() {
    use friends_core::updates::NotNow;
    assert_eq!(NotNow::Installing.message(), None);
    assert!(NotNow::Looking.message().unwrap().contains("Still looking"));
    assert!(NotNow::NothingToInstall
        .message()
        .unwrap()
        .contains("no new version"));
}
