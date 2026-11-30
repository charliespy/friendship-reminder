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

/// The person as the UI has them, from the view: what it sends back to undo a Done.
fn shown(app: &App, id: u64) -> Value {
    let view = serde_json::to_value(app.view(today())).unwrap();
    view["people"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == id)
        .unwrap()
        .clone()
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

fn undo_args(id: u64, done: &str, before: &Value) -> Value {
    json!({
        "id": id,
        "done": done,
        "previous": {
            "lastConnected": before["lastConnected"],
            "frequencyDays": before["frequencyDays"],
            "nextTarget": before["nextTarget"],
            "notificationDate": before["notificationDate"],
            "overdue": before["overdue"],
            "missedTarget": before.get("missedTarget").cloned().unwrap_or(Value::Null),
            "notifiedFor": before["notifiedFor"],
        }
    })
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
    let shown_before = shown(&app, id);

    app.call("mark_done", json!({"id": id, "on": "2026-08-16"}), today())
        .unwrap();
    assert!(!app.data().person(id).unwrap().overdue);

    app.call(
        "undo_done",
        undo_args(id, "2026-08-16", &shown_before),
        today(),
    )
    .unwrap();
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
    let shown_before = shown(&app, id);
    app.call("mark_done", json!({"id": id}), today()).unwrap();
    app.call(
        "undo_done",
        undo_args(id, "2026-08-19", &shown_before),
        today(),
    )
    .unwrap();
    assert_eq!(schedule(app.data().person(id).unwrap()), schedule(&before));
}

#[test]
fn a_done_changed_since_cant_be_undone() {
    let mut app = app("changed");
    let id = add(&mut app, "Ada", "2026-07-01");
    let shown_before = shown(&app, id);
    app.call("mark_done", json!({"id": id}), today()).unwrap();
    // Edited on another window meanwhile: a different last time in touch.
    app.call(
        "update_person",
        json!({"id": id, "name": "Ada", "frequencyDays": 30, "lastConnected": "2026-08-18"}),
        today(),
    )
    .unwrap();
    let now = app.data().person(id).unwrap().clone();
    let err = app
        .call(
            "undo_done",
            undo_args(id, "2026-08-19", &shown_before),
            today(),
        )
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::Invalid);
    assert_eq!(
        err.message,
        "Ada has changed since, so this can't be undone. Edit them instead."
    );
    assert_eq!(app.data().person(id).unwrap(), &now);
    // Someone deleted meanwhile.
    app.call("delete_people", json!({"ids": [id]}), today())
        .unwrap();
    let err = app
        .call(
            "undo_done",
            undo_args(id, "2026-08-18", &shown_before),
            today(),
        )
        .unwrap_err();
    assert_eq!(err.message, "That person isn't in your list any more.");
}

#[test]
fn an_undone_done_syncs_like_any_edit() {
    let mut app = app("sync");
    let id = add(&mut app, "Ada", "2026-07-01");
    let sent = app.sync_start(OWNER).unwrap();
    app.sync_pushed(&sent).unwrap();
    let synced = app.data().person(id).unwrap().clone();
    assert!(!app.has_unsynced());
    let shown_before = shown(&app, id);
    app.call("mark_done", json!({"id": id}), today()).unwrap();
    // The Done went up before the undo.
    let sent = app.sync_start(OWNER).unwrap();
    app.sync_pushed(&sent).unwrap();
    app.call(
        "undo_done",
        undo_args(id, "2026-08-19", &shown_before),
        today(),
    )
    .unwrap();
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
