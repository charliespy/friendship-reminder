//! Taking back a Done or a removed blocked range, and errors that say which field they are about.

use std::fs;
use std::path::PathBuf;

use chrono::NaiveDate;
use friends_core::api::{App, ErrorKind};
use friends_core::model::{Data, Field, Person};
use friends_core::store::Store;
use serde_json::{json, Value};

fn date(y: i32, m: u32, d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, d).unwrap()
}

// Wednesday Aug 19, 2026.
fn today() -> NaiveDate {
    date(2026, 8, 19)
}

const OWNER: &str = "11111111-1111-1111-1111-111111111111";

fn app(name: &str) -> App {
    let dir = std::env::temp_dir().join(format!("friends-undo-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let path: PathBuf = dir.join("friends.json");
    App::open(Store::new(&path)).unwrap()
}

fn add(app: &mut App, name: &str, last: &str) -> u64 {
    let view = app
        .call(
            "add_person",
            json!({"name": name, "frequencyDays": 30, "lastConnected": last}),
            today(),
        )
        .unwrap();
    view.people
        .iter()
        .find(|p| p.person.name == name)
        .unwrap()
        .person
        .id
}

/// The fields of a person a Done changes, and its undo must put back.
fn schedule(p: &Person) -> impl PartialEq + std::fmt::Debug {
    (
        p.last_connected,
        p.frequency_days,
        p.next_target,
        p.notification_date,
        p.overdue,
        p.missed_target,
        p.notified_for,
    )
}

/// Marks a Done: the token its Undo takes (the core keeps what the Done changed).
fn done(app: &mut App, args: Value) -> u64 {
    app.call("mark_done", args, today())
        .unwrap()
        .undo_token
        .expect("a Done that changed something can be undone")
}

fn undo(
    app: &mut App,
    token: u64,
) -> Result<friends_core::api::Answer, friends_core::api::ApiError> {
    app.call("undo", json!({ "token": token }), today())
}

#[test]
fn undoing_a_done_puts_a_missed_person_back_exactly() {
    let mut app = app("missed");
    // Jul 1 + 30 = Jul 31 -> Sat Aug 1: missed, pushed on to the weekend after.
    let id = add(&mut app, "Ada", "2026-07-01");
    // Notified for their reminder already.
    app.tick(today()).unwrap();
    let before = app.data().person(id).unwrap().clone();
    assert!(before.overdue);
    assert!(before.missed_target.is_some());
    assert!(before.notified_for.is_some());

    let token = done(&mut app, json!({"id": id, "on": "2026-08-16"}));
    assert!(!app.data().person(id).unwrap().overdue);

    undo(&mut app, token).unwrap();
    let after = app.data().person(id).unwrap();
    assert_eq!(schedule(after), schedule(&before));
    // Undone, the reminder they were notified for isn't sent again.
    assert!(app.tick(today()).unwrap().is_empty());
}

#[test]
fn undoing_a_done_puts_someone_not_yet_due_back_exactly() {
    let mut app = app("upcoming");
    let id = add(&mut app, "Ada", "2026-08-10");
    let before = app.data().person(id).unwrap().clone();
    let token = done(&mut app, json!({"id": id}));
    undo(&mut app, token).unwrap();
    assert_eq!(schedule(app.data().person(id).unwrap()), schedule(&before));
}

#[test]
fn a_done_changed_since_cant_be_undone() {
    let mut app = app("changed");
    let id = add(&mut app, "Ada", "2026-07-01");
    let token = done(&mut app, json!({"id": id}));
    // Edited on another window meanwhile: a different last time in touch.
    app.call(
        "update_person",
        json!({"id": id, "name": "Ada", "frequencyDays": 30, "lastConnected": "2026-08-18"}),
        today(),
    )
    .unwrap();
    let now = app.data().person(id).unwrap().clone();
    let err = undo(&mut app, token).unwrap_err();
    assert_eq!(err.kind, ErrorKind::Invalid);
    assert_eq!(
        err.message,
        "Ada has changed since, so this can't be undone. Edit them instead."
    );
    assert_eq!(app.data().person(id).unwrap(), &now);
    // Someone deleted meanwhile.
    app.call("delete_people", json!({"ids": [id]}), today())
        .unwrap();
    let err = undo(&mut app, token).unwrap_err();
    assert_eq!(err.message, "That person isn't in your list any more.");
}

#[test]
fn a_done_whose_frequency_changed_since_cant_be_undone() {
    let mut app = app("frequency-changed");
    let id = add(&mut app, "Ada", "2026-07-01");
    let token = done(&mut app, json!({"id": id}));
    let after_done = app.data().person(id).unwrap().clone();
    // Only How often changed: the edit form leaves the last time in touch out.
    app.call(
        "update_person",
        json!({"id": id, "name": "Ada", "frequencyDays": 90}),
        today(),
    )
    .unwrap();
    let now = app.data().person(id).unwrap().clone();
    assert_eq!(now.last_connected, after_done.last_connected);
    assert_eq!(now.frequency_days, 90);
    assert_ne!(now.next_target, after_done.next_target);
    let err = undo(&mut app, token).unwrap_err();
    assert_eq!(err.kind, ErrorKind::Invalid);
    assert_eq!(
        err.message,
        "Ada has changed since, so this can't be undone. Edit them instead."
    );
    // Still every 90 days, with the same next date.
    assert_eq!(app.data().person(id).unwrap(), &now);
}

#[test]
fn an_undone_done_syncs_like_any_edit() {
    let mut app = app("sync");
    let id = add(&mut app, "Ada", "2026-07-01");
    let sent = app.sync_start(OWNER).unwrap();
    app.sync_pushed(&sent).unwrap();
    let synced = app.data().person(id).unwrap().clone();
    assert!(!app.has_unsynced());
    let token = done(&mut app, json!({"id": id}));
    // The Done went up before the undo.
    let sent = app.sync_start(OWNER).unwrap();
    app.sync_pushed(&sent).unwrap();
    undo(&mut app, token).unwrap();
    assert!(app.has_unsynced());
    let up = app.sync_start(OWNER).unwrap();
    assert_eq!(up.people.len(), 1);
    assert_eq!(up.people[0].last_connected, Some(synced.last_connected));
    assert!(up.people[0].modified_at > synced.modified);
}

#[test]
fn removing_a_blocked_range_and_adding_it_back_leaves_everyone_as_before() {
    let mut data = Data::default(); // weekends only
                                    // Jul 1 + 30 = Jul 31 -> Sat Aug 1: missed. Jul 20 + 30 = Aug 19 -> Sat Aug 22, in the range.
    data.add_person("Ada", 30, date(2026, 7, 1), today())
        .unwrap();
    data.add_person("Bea", 30, date(2026, 7, 20), today())
        .unwrap();
    let id = data
        .add_blocked(date(2026, 8, 21), date(2026, 8, 30), "Winter trip", today())
        .unwrap();
    let before: Vec<_> = data.people.iter().map(schedule).collect();
    let start = data.blocked[0].start;
    let end = data.blocked[0].end;
    let label = data.blocked[0].label.clone();
    assert!(data.delete_blocked(id, today()));
    data.add_blocked(start, end, &label, today()).unwrap();
    let after: Vec<_> = data.people.iter().map(schedule).collect();
    assert_eq!(after, before);
    assert_eq!(data.blocked[0].label, "Winter trip");
}

#[test]
fn errors_say_which_field_they_are_about() {
    let mut data = Data::default();
    let field = |r: Result<u64, friends_core::model::Invalid>| r.unwrap_err().field;
    assert_eq!(
        field(data.add_person(" ", 30, today(), today())),
        Some(Field::Name)
    );
    assert_eq!(
        field(data.add_person("Ada", 31, today(), today())),
        Some(Field::FrequencyDays)
    );
    assert_eq!(
        field(data.add_person("Ada", 30, date(1800, 1, 1), today())),
        Some(Field::LastConnected)
    );
    assert_eq!(
        field(data.add_person("Ada", 30, date(2026, 8, 20), today())),
        Some(Field::LastConnected)
    );
    assert_eq!(
        field(data.add_blocked(date(2026, 8, 20), date(2026, 8, 19), "", today())),
        Some(Field::End)
    );
    assert_eq!(
        field(data.add_blocked(date(1800, 8, 20), date(2026, 8, 19), "", today())),
        Some(Field::Start)
    );
    assert_eq!(
        field(data.add_blocked(date(2026, 8, 20), date(2050, 8, 19), "", today())),
        Some(Field::End)
    );
    assert_eq!(
        field(data.add_blocked(today(), today(), &"a".repeat(101), today())),
        Some(Field::Label)
    );

    // The UI gets it as `field`, named as the command's argument.
    let mut app = app("field");
    let err = app
        .call(
            "add_person",
            json!({"name": "Ada", "frequencyDays": 30, "lastConnected": "1800-01-01"}),
            today(),
        )
        .unwrap_err();
    let json = serde_json::to_value(&err).unwrap();
    assert_eq!(json["field"], "lastConnected");
    assert_eq!(json["message"], "Pick a date between 1900 and today.");
    // Errors about no field in particular leave it out.
    let err = app.call("rm_rf", json!({}), today()).unwrap_err();
    assert!(serde_json::to_value(&err).unwrap().get("field").is_none());
}

#[test]
fn undo_puts_back_what_the_core_had_not_what_a_window_showed() {
    let mut app = app("stale");
    let id = add(&mut app, "Ada", "2026-07-01");
    app.tick(today()).unwrap();
    let before = app.data().person(id).unwrap().clone();
    let token = done(&mut app, json!({"id": id}));
    // The UI sends no schedule of its own: anything more than the token is refused.
    let err = app
        .call(
            "undo",
            json!({"token": token, "previous": {"nextTarget": "2030-01-01"}}),
            today(),
        )
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::BadCall);
    undo(&mut app, token).unwrap();
    assert_eq!(schedule(app.data().person(id).unwrap()), schedule(&before));
}

#[test]
fn each_undo_takes_back_its_own_done_once() {
    let mut app = app("latest");
    let id = add(&mut app, "Ada", "2026-07-01");
    // Nothing to take back yet.
    let err = undo(&mut app, 1).unwrap_err();
    assert_eq!(err.message, "That can't be undone.");
    let first = done(&mut app, json!({"id": id, "on": "2026-08-16"}));
    let between = app.data().person(id).unwrap().clone();
    // Another window's Done of the same person, meanwhile.
    let second = done(&mut app, json!({"id": id}));
    // The first Done's Undo doesn't take back the second.
    let err = undo(&mut app, first).unwrap_err();
    assert_eq!(
        err.message,
        "Ada has changed since, so this can't be undone. Edit them instead."
    );
    undo(&mut app, second).unwrap();
    // Back to just after the first Done, not before it.
    assert_eq!(schedule(app.data().person(id).unwrap()), schedule(&between));
    let err = undo(&mut app, second).unwrap_err();
    assert_eq!(err.message, "That can't be undone.");
}

#[test]
fn only_the_answer_to_the_change_carries_its_undo() {
    let mut app = app("answer");
    let id = add(&mut app, "Ada", "2026-07-01");
    done(&mut app, json!({"id": id}));
    // Views sent to every window (the regular check, a sync) have no place for one; and another
    // command's answer carries none.
    assert!(serde_json::to_value(app.view(today()))
        .unwrap()
        .get("undoToken")
        .is_none());
    let view = app.call("get_view", json!({}), today()).unwrap();
    assert_eq!(view.undo_token, None);
}

#[test]
fn a_done_that_changes_nothing_offers_no_undo() {
    let mut app = app("same");
    let id = add(&mut app, "Ada", "2026-08-19");
    let view = app
        .call("mark_done", json!({"id": id, "on": "2026-08-19"}), today())
        .unwrap();
    assert_eq!(view.undo_token, None);
}

#[test]
fn an_undo_that_couldnt_be_saved_can_be_tried_again() {
    let dir = std::env::temp_dir().join(format!("friends-undo-test-{}-retry", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("friends.json");
    let mut app = App::open(Store::new(&path)).unwrap();
    let id = add(&mut app, "Ada", "2026-08-10");
    let before = app.data().person(id).unwrap().clone();
    let token = done(&mut app, json!({"id": id}));
    fs::remove_dir_all(&dir).unwrap();
    fs::write(&dir, "not a folder").unwrap();
    assert_eq!(undo(&mut app, token).unwrap_err().kind, ErrorKind::Storage);
    fs::remove_file(&dir).unwrap();
    fs::create_dir_all(&dir).unwrap();
    undo(&mut app, token).unwrap();
    assert_eq!(schedule(app.data().person(id).unwrap()), schedule(&before));
}

#[test]
fn a_removed_blocked_range_comes_back_with_its_undo() {
    let mut app = app("blocked");
    let id = add(&mut app, "Ada", "2026-07-20");
    let before = app.data().person(id).unwrap().clone();
    let view = app
        .call(
            "add_blocked",
            json!({"start": "2026-08-21", "end": "2026-08-30", "label": "Winter trip"}),
            today(),
        )
        .unwrap();
    let range = view.blocked[0].id;
    let with_range = app.data().person(id).unwrap().clone();
    assert_ne!(schedule(&with_range), schedule(&before));
    let token = app
        .call("delete_blocked", json!({"id": range}), today())
        .unwrap()
        .undo_token
        .unwrap();
    let view = undo(&mut app, token).unwrap();
    assert_eq!(view.blocked.len(), 1);
    assert_eq!(view.blocked[0].label, "Winter trip");
    assert_eq!(
        schedule(app.data().person(id).unwrap()),
        schedule(&with_range)
    );
    assert_eq!(
        undo(&mut app, token).unwrap_err().message,
        "That can't be undone."
    );
}

#[test]
fn a_done_cant_be_undone_once_the_days_or_blocked_dates_changed() {
    // The schedule from before the Done was worked out under the old rules: put back now, it could
    // land on a day that is blocked or no longer counts.
    let mut app = app("rules");
    let id = add(&mut app, "Ada", "2026-07-20");
    let token = done(&mut app, json!({"id": id}));
    app.call(
        "add_blocked",
        json!({"start": "2026-08-21", "end": "2026-08-30", "label": "Trip"}),
        today(),
    )
    .unwrap();
    let now = app.data().person(id).unwrap().clone();
    let err = undo(&mut app, token).unwrap_err();
    assert_eq!(
        err.message,
        "Your days or blocked dates changed since, so this can't be undone. Edit Ada instead."
    );
    assert_eq!(app.data().person(id).unwrap(), &now);

    let id = add(&mut app, "Bea", "2026-07-20");
    let token = done(&mut app, json!({"id": id}));
    app.call(
        "set_day_toggle",
        json!({"dayToggle": "weekdaysOnly"}),
        today(),
    )
    .unwrap();
    let err = undo(&mut app, token).unwrap_err();
    assert!(err
        .message
        .starts_with("Your days or blocked dates changed since"));
}

#[test]
fn a_done_that_couldnt_be_saved_leaves_nothing_to_undo() {
    let dir =
        std::env::temp_dir().join(format!("friends-undo-test-{}-unsaved", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("friends.json");
    let mut app = App::open(Store::new(&path)).unwrap();
    let id = add(&mut app, "Ada", "2026-08-10");
    // The folder goes away, so the next save fails.
    fs::remove_dir_all(&dir).unwrap();
    fs::write(&dir, "not a folder").unwrap();
    let err = app
        .call("mark_done", json!({"id": id, "on": "2026-08-19"}), today())
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::Storage);
    // It would have had the first token.
    let err = undo(&mut app, 1).unwrap_err();
    assert_eq!(err.message, "That can't be undone.");
    let _ = fs::remove_file(&dir);
}

#[test]
fn signing_in_to_another_account_leaves_nothing_to_undo() {
    let mut app = app("account");
    let sent = app.sync_start(OWNER).unwrap();
    app.sync_pushed(&sent).unwrap();
    app.call(
        "add_blocked",
        json!({"start": "2026-08-21", "end": "2026-08-30", "label": "Trip"}),
        today(),
    )
    .unwrap();
    let range = app.data().blocked[0].id;
    let token = app
        .call("delete_blocked", json!({"id": range}), today())
        .unwrap()
        .undo_token
        .unwrap();
    // Another account's list takes this one's place: the old Trip mustn't land in it.
    app.sync_start("22222222-2222-2222-2222-222222222222")
        .unwrap();
    assert_eq!(
        undo(&mut app, token).unwrap_err().message,
        "That can't be undone."
    );
    assert!(app.data().blocked.is_empty());
}

/// The names of the files next to the data file that are copies of the list labelled `label`
/// (`friends.json.<label>-<n>`).
fn copies_of(dir: &std::path::Path, label: &str) -> Vec<String> {
    fs::read_dir(dir)
        .unwrap()
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|name| name.contains(label))
        .collect()
}

#[test]
fn a_switch_of_account_that_couldnt_be_saved_keeps_undo_and_leaves_no_copy() {
    let dir = std::env::temp_dir().join(format!("friends-undo-test-{}-switch", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("friends.json");
    let mut app = App::open(Store::new(&path)).unwrap();
    let id = add(&mut app, "Ada", "2026-07-01");
    let sent = app.sync_start(OWNER).unwrap();
    app.sync_pushed(&sent).unwrap();
    let before = app.data().person(id).unwrap().clone();
    let token = done(&mut app, json!({"id": id}));
    // A folder where the data file writes its temporary file (`Store::save` names it after the
    // file and this process) makes the data file's save fail. The copy's temporary file has
    // another name, so only the data file's save is in the way.
    let blocker = dir.join(format!("friends.json.tmp-{}", std::process::id()));
    fs::create_dir(&blocker).unwrap();
    // Sync tries again later, so twice.
    for _ in 0..2 {
        assert!(
            app.sync_start("22222222-2222-2222-2222-222222222222")
                .is_err(),
            "the data file was saved: if `Store::save` names its temporary file differently \
             now, move `blocker` to that name"
        );
    }
    assert_eq!(app.data().people.len(), 1);
    // The data file still holds the list, so no copy of it is left next to it.
    let copies = copies_of(&dir, "other-account");
    assert!(copies.is_empty(), "copies left: {copies:?}");
    // A copy could be saved all along, so the copies were made and removed again: the errors
    // above were the data file's.
    let probe = Store::new(&path).save_copy(app.data(), "probe").unwrap();
    fs::remove_file(probe).unwrap();
    // The list on screen is still the one the Done was in, so its Undo still works.
    fs::remove_dir(&blocker).unwrap();
    undo(&mut app, token).unwrap();
    assert_eq!(schedule(app.data().person(id).unwrap()), schedule(&before));
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_sign_out_that_couldnt_be_saved_keeps_the_list_and_undo_and_leaves_no_copy() {
    let dir =
        std::env::temp_dir().join(format!("friends-undo-test-{}-sign-out", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("friends.json");
    let mut app = App::open(Store::new(&path)).unwrap();
    add(&mut app, "Ada", "2026-07-01");
    let sent = app.sync_start(OWNER).unwrap();
    app.sync_pushed(&sent).unwrap();
    // Added after the last sync: it never reached the account, so signing out keeps a copy.
    let id = add(&mut app, "Grace", "2026-07-01");
    assert!(app.has_unsent());
    let before = app.data().person(id).unwrap().clone();
    let token = done(&mut app, json!({"id": id}));
    let data_before = app.data().clone();
    // As in the switch of account above: a folder where the data file writes its temporary file
    // makes only the data file's save fail; the copy's temporary file has another name.
    let blocker = dir.join(format!("friends.json.tmp-{}", std::process::id()));
    fs::create_dir(&blocker).unwrap();
    // The user may try again, so twice.
    for _ in 0..2 {
        assert!(
            app.leave_account(Some(OWNER), true).is_err(),
            "the data file was saved: if `Store::save` names its temporary file differently \
             now, move `blocker` to that name"
        );
    }
    // Nothing changed: the same list, still the account's, with the same thing unsent.
    assert_eq!(app.data(), &data_before);
    assert!(app.data().belongs_to(OWNER));
    assert!(app.has_unsent());
    // The data file still holds the list, so no copy of it is left next to it.
    let on_disk = App::open(Store::new(&path)).unwrap();
    assert_eq!(on_disk.data().people, data_before.people);
    assert!(on_disk.data().belongs_to(OWNER));
    let copies = copies_of(&dir, "signed-out");
    assert!(copies.is_empty(), "copies left: {copies:?}");
    // A copy could be saved all along, so the copies were made and removed again: the errors
    // above were the data file's.
    let probe = Store::new(&path).save_copy(app.data(), "probe").unwrap();
    fs::remove_file(probe).unwrap();
    // The Done made before the failed sign-out can still be undone.
    fs::remove_dir(&blocker).unwrap();
    undo(&mut app, token).unwrap();
    assert_eq!(schedule(app.data().person(id).unwrap()), schedule(&before));
    // Once the data file can be saved, signing out clears the list and keeps exactly one copy.
    assert!(app.leave_account(Some(OWNER), true).unwrap());
    assert!(app.data().people.is_empty());
    assert!(App::open(Store::new(&path))
        .unwrap()
        .data()
        .people
        .is_empty());
    assert_eq!(copies_of(&dir, "signed-out"), ["friends.json.signed-out-1"]);
    let copy = App::open(Store::new(dir.join("friends.json.signed-out-1"))).unwrap();
    let names: Vec<_> = copy.data().people.iter().map(|p| p.name.clone()).collect();
    assert_eq!(names, ["Ada", "Grace"]);
    // The copy is the list as it was when signing out: Grace's Done taken back.
    assert_eq!(schedule(copy.data().person(id).unwrap()), schedule(&before));
    let _ = fs::remove_dir_all(&dir);
}

static NOW: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(1_000_000);

#[test]
fn an_undo_left_for_long_is_too_late() {
    use std::sync::atomic::Ordering;
    let mut app = app("late");
    app.set_clock(|| NOW.load(Ordering::SeqCst));
    let id = add(&mut app, "Ada", "2026-07-01");
    let token = done(&mut app, json!({"id": id}));
    // Ten minutes and more on: Undo was offered for a few seconds.
    NOW.fetch_add(10 * 60 * 1000 + 1, Ordering::SeqCst);
    assert_eq!(
        undo(&mut app, token).unwrap_err().message,
        "That can't be undone."
    );
}

#[test]
fn only_the_twenty_latest_changes_can_be_undone() {
    let mut app = app("twenty");
    let ids: Vec<u64> = (0..21)
        .map(|i| add(&mut app, &format!("Person {i}"), "2026-07-01"))
        .collect();
    let before: Vec<Person> = ids[..2]
        .iter()
        .map(|id| app.data().person(*id).unwrap().clone())
        .collect();
    // 21 Dones, each of someone else, so none changes what an earlier one did.
    let tokens: Vec<u64> = ids
        .iter()
        .map(|id| done(&mut app, json!({"id": id})))
        .collect();
    // The oldest fell out of the 20 the core keeps (the real clock: far from the ten minutes an
    // Undo lasts, so that limit isn't why).
    let err = undo(&mut app, tokens[0]).unwrap_err();
    assert_eq!(err.kind, ErrorKind::Invalid);
    assert_eq!(err.message, "That can't be undone.");
    assert_ne!(
        schedule(app.data().person(ids[0]).unwrap()),
        schedule(&before[0])
    );
    // The next oldest is the 20th latest: still kept.
    undo(&mut app, tokens[1]).unwrap();
    assert_eq!(
        schedule(app.data().person(ids[1]).unwrap()),
        schedule(&before[1])
    );
}

#[test]
fn undo_doesn_t_add_a_blocked_range_twice() {
    let mut app = app("twice");
    let trip = json!({"start": "2026-08-21", "end": "2026-08-30", "label": "Trip"});
    app.call("add_blocked", trip.clone(), today()).unwrap();
    let range = app.data().blocked[0].id;
    let token = app
        .call("delete_blocked", json!({"id": range}), today())
        .unwrap()
        .undo_token
        .unwrap();
    // Added again meanwhile (by hand, or from another device).
    app.call("add_blocked", trip, today()).unwrap();
    undo(&mut app, token).unwrap();
    assert_eq!(app.data().blocked.len(), 1);
}

#[test]
fn a_blocked_range_put_back_by_undo_doesn_t_stop_an_earlier_done_s_undo() {
    let mut app = app("order");
    for (start, end) in [("2026-09-01", "2026-09-03"), ("2026-10-01", "2026-10-03")] {
        app.call(
            "add_blocked",
            json!({"start": start, "end": end, "label": ""}),
            today(),
        )
        .unwrap();
    }
    let id = add(&mut app, "Ada", "2026-07-01");
    let before = app.data().person(id).unwrap().clone();
    let token = done(&mut app, json!({"id": id}));
    // Remove the first range and put it back: the same ranges, in another order.
    let first = app.data().blocked[0].id;
    let removed = app
        .call("delete_blocked", json!({"id": first}), today())
        .unwrap()
        .undo_token
        .unwrap();
    undo(&mut app, removed).unwrap();
    undo(&mut app, token).unwrap();
    assert_eq!(schedule(app.data().person(id).unwrap()), schedule(&before));
}

#[test]
fn undo_brings_back_one_of_two_identical_blocked_ranges() {
    let mut app = app("same-twice");
    let trip = json!({"start": "2026-08-21", "end": "2026-08-30", "label": "Trip"});
    app.call("add_blocked", trip.clone(), today()).unwrap();
    app.call("add_blocked", trip, today()).unwrap();
    let range = app.data().blocked[0].id;
    let token = app
        .call("delete_blocked", json!({"id": range}), today())
        .unwrap()
        .undo_token
        .unwrap();
    undo(&mut app, token).unwrap();
    assert_eq!(app.data().blocked.len(), 2);
}

#[test]
fn two_identical_blocked_ranges_both_come_back_whichever_undo_goes_first() {
    let mut app = app("both");
    let trip = json!({"start": "2026-08-21", "end": "2026-08-30", "label": "Trip"});
    app.call("add_blocked", trip.clone(), today()).unwrap();
    app.call("add_blocked", trip, today()).unwrap();
    let mut tokens = Vec::new();
    for _ in 0..2 {
        let range = app.data().blocked[0].id;
        tokens.push(
            app.call("delete_blocked", json!({"id": range}), today())
                .unwrap()
                .undo_token
                .unwrap(),
        );
    }
    // The first removal's Undo first.
    undo(&mut app, tokens[0]).unwrap();
    undo(&mut app, tokens[1]).unwrap();
    assert_eq!(app.data().blocked.len(), 2);
}
