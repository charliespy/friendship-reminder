//! The commands the UI calls, by name with JSON arguments, and what they answer.
//!
//! The Tauri shell and the end-to-end test server both call [`App::call`], so the tests exercise the same
//! code the app runs. Every command answers with the whole [`View`], so the UI never has to work out a
//! schedule itself.

use std::collections::{HashMap, HashSet};
use std::io;
use std::path::PathBuf;

use chrono::{NaiveDate, NaiveDateTime};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::import::{FileRead, Names, Options, Unreadable, MAX_FILE_BYTES};
use crate::model::{BeforeDone, Blocked, Data, Field, Guide, NewPerson, Person, Settings};
use crate::schedule::{DaySet, DayToggle};
use crate::store::{Loaded, Store};
use crate::sync::Changes;

/// What the UI shows: everything, worked out for `today`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub today: NaiveDate,
    /// Soonest reminder first, then by name.
    pub people: Vec<PersonView>,
    pub blocked: Vec<Blocked>,
    pub settings: Settings,
    /// When the data file couldn't be read at launch: where it was moved, so the UI can say so.
    pub unreadable_file: Option<String>,
    /// The guide's steps still ahead, in the order they come; empty once the guide is over (the app
    /// shows itself then).
    pub guide_left: Vec<GuideStep>,
    /// "Not now" was pressed twice on the offer to turn on notifications, on this device: it stays
    /// away (Settings still has the switch).
    pub notifications_declined: bool,
    /// The Mac app looks for a new version of itself on its own (on this device).
    pub check_updates: bool,
}

/// What a command answers its caller: the new view, and when the command made a change Undo can
/// take back (a Done, removing blocked dates), the token for `undo`. The token is the caller's
/// alone: the other windows get only the view.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    #[serde(flatten)]
    pub view: View,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub undo_token: Option<u64>,
}

impl std::ops::Deref for Answer {
    type Target = View;
    fn deref(&self) -> &View {
        &self.view
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonView {
    #[serde(flatten)]
    pub person: Person,
    /// The reminder is showing now.
    pub due: bool,
    /// Done's "On the day suggested" answer: the day the app suggested (see
    /// `Person::suggested_day`), when it was before today.
    pub suggested_earlier: Option<NaiveDate>,
    /// Today is the day suggested, so Done's "Today" answer says so.
    pub suggested_today: bool,
    /// The earliest day Done's "Another day" offers: the day after the last time in touch (see
    /// `Person::earliest_done`), since Done on that day again changes nothing. Only used when
    /// `another_day` is set.
    pub first_another_day: NaiveDate,
    /// The day Done's "Another day" starts on: the day suggested when it went by, else yesterday
    /// (today has its own answer), always after the last time in touch (Done on that day again
    /// changes nothing). Left out when there's no such day (in touch yesterday or today).
    pub another_day: Option<NaiveDate>,
}

/// Why a command failed, with a message fit to show the user.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub kind: ErrorKind,
    pub message: String,
    /// The input the error is about (an `Invalid` one), so the UI shows it under that field.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<Field>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorKind {
    /// The input can't be used (an empty name, a range that ends before it starts).
    Invalid,
    /// The data couldn't be saved.
    Storage,
    /// No such command, or arguments of the wrong shape: a bug in the UI.
    BadCall,
}

impl ApiError {
    pub fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        ApiError {
            kind,
            message: message.into(),
            field: None,
        }
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ApiError {}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PersonArgs {
    name: String,
    frequency_days: u32,
    last_connected: NaiveDate,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PeopleArgs {
    people: Vec<NewPerson>,
    last_connected: NaiveDate,
}

/// A step of the first-run guide.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GuideStep {
    SignIn,
    Import,
    Ready,
}

/// The guide's steps not behind you yet, in order.
fn guide_left(g: &Guide) -> Vec<GuideStep> {
    [
        (g.sign_in, GuideStep::SignIn),
        (g.import, GuideStep::Import),
        (g.ready, GuideStep::Ready),
    ]
    .into_iter()
    .filter(|(done, _)| !done)
    .map(|(_, step)| step)
    .collect()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct GuideArgs {
    step: GuideStep,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdatePersonArgs {
    id: u64,
    name: String,
    frequency_days: u32,
    /// Left out when the form didn't change it, so a "Done" made meanwhile isn't undone.
    #[serde(default)]
    last_connected: Option<NaiveDate>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdArgs {
    id: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdsArgs {
    ids: Vec<u64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BlockedArgs {
    start: NaiveDate,
    end: NaiveDate,
    #[serde(default)]
    label: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ToggleArgs {
    day_toggle: DayToggle,
    /// The days for "Custom day", saved with the setting in one change. Left out, they stay.
    #[serde(default)]
    custom_days: Option<DaySet>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DoneArgs {
    id: u64,
    /// The day you were in touch; today when left out.
    #[serde(default)]
    on: Option<NaiveDate>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct UndoArgs {
    token: u64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OnArgs {
    on: bool,
}

/// Reads a file of people to add against the list in `data` (see [`App::read_file`]). On its own,
/// so the app can read a big file on a copy of the list without holding up other commands.
pub fn read_file(data: &Data, a: Value, today: NaiveDate) -> Result<FileRead, ApiError> {
    use base64::Engine;
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct FileArgs {
        file_name: String,
        data: String,
        #[serde(default)]
        names: Option<Names>,
        #[serde(default)]
        day_first: bool,
    }
    let p: FileArgs = args("read_file", a)?;
    // Base64 takes 4 characters for every 3 bytes: anything longer is over the limit anyway.
    if p.data.len() > MAX_FILE_BYTES / 3 * 4 + 4 {
        return Err(ApiError::new(
            ErrorKind::Invalid,
            "That file is over 5 MB. Pick a smaller one.",
        ));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(p.data.as_bytes())
        .map_err(|e| ApiError::new(ErrorKind::BadCall, format!("read_file: data: {e}")))?;
    let options = Options {
        names: p.names,
        day_first: p.day_first,
    };
    crate::import::read(&p.file_name, &bytes, data, today, options)
        .map_err(|Unreadable(message)| ApiError::new(ErrorKind::Invalid, message))
}

fn args<T: for<'de> Deserialize<'de>>(cmd: &str, value: Value) -> Result<T, ApiError> {
    // A command with no arguments may be called with `null`.
    let value = if value.is_null() {
        Value::Object(Default::default())
    } else {
        value
    };
    serde_json::from_value(value)
        .map_err(|e| ApiError::new(ErrorKind::BadCall, format!("{cmd}: {e}")))
}

/// The most reminders [`App::plan_notifications`] books at once. iOS keeps 64 scheduled
/// notifications per app; this leaves room under that.
pub const MAX_PLANNED: usize = 60;

/// A reminder to hand to the system ahead of time, for the morning of `date`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Planned {
    /// The person's id.
    pub person: u64,
    pub date: NaiveDate,
    pub body: String,
}

/// The hour of the morning a booked reminder comes, on the device's clock.
pub const MORNING_HOUR: u32 = 9;

/// A reminder as booked: when it comes, on the device's clock (whatever its time zone), and what
/// it says. A wall-clock time, never stored: the next booking works it out again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Booking {
    pub person: u64,
    pub at: NaiveDateTime,
    pub body: String,
}

/// The plan's reminders at [`MORNING_HOUR`] on their day, leaving out any whose morning isn't after
/// `now` (today's, once 9:00 has come: the person shows in the list instead).
pub fn bookings(plan: &[Planned], now: NaiveDateTime) -> Vec<Booking> {
    plan.iter()
        .filter_map(|p| {
            let at = p.date.and_hms_opt(MORNING_HOUR, 0, 0)?;
            (at > now).then(|| Booking {
                person: p.person,
                at,
                body: p.body.clone(),
            })
        })
        .collect()
}

/// What a reminder about `person` says.
pub fn reminder_text(person: &Person) -> String {
    if person.overdue {
        format!("Still a good time to reach out to {}.", person.name)
    } else {
        format!("It's time to reach out to {}.", person.name)
    }
}

/// The app's data and where it is saved.
pub struct App {
    store: Store,
    data: Data,
    unreadable_file: Option<PathBuf>,
    /// The time now, in milliseconds since 1970, to stamp changes with (see [`crate::sync`]).
    clock: fn() -> i64,
    /// The changes Undo can take back, by token, in this run of the app, with when they were made
    /// (`clock`). Not saved: Undo is offered for a few seconds only.
    undoable: HashMap<u64, (i64, Undoable)>,
    /// The last token handed out.
    last_token: u64,
    /// The blocked ranges Undo put back in this run of the app (not ranges added again by hand).
    put_back: HashSet<u64>,
}

/// The blocked ranges in date order: the same ranges in another order (one put back by Undo, or
/// reordered by a sync) are the same rules.
fn sorted_ranges(d: &Data) -> Vec<crate::schedule::BlockedRange> {
    let mut ranges = d.ranges();
    ranges.sort_by_key(|r| (r.start, r.end));
    ranges
}

/// How many recent changes stay undoable (Undo is offered for a few seconds, one at a time).
const UNDOABLE: u64 = 20;

/// How long a change stays undoable, in milliseconds: far longer than Undo is offered, so only a
/// forgotten offer (a window hidden with it held open) runs out.
const UNDO_FOR_MS: i64 = 10 * 60 * 1000;

/// What a command did that Undo cares about, kept only once the command's change is saved.
#[derive(Default)]
struct Outcome {
    /// A change Undo can take back.
    undoable: Option<Undoable>,
    /// The token an `undo` used up (an undo that wasn't saved can be tried again).
    used: Option<u64>,
    /// A blocked range an `undo` put back.
    put_back: Option<u64>,
}

/// A change Undo can take back.
enum Undoable {
    /// People added together (from a file): removed again (those still in the list), unless any
    /// of them was changed since (a Done, an edit, here or synced down): that would be lost too.
    /// Each as added: id, name, how often, last time in touch.
    Added {
        people: Vec<(u64, String, u32, NaiveDate)>,
    },
    /// A Done: the day it recorded, the person's schedule before it, and the rules that schedule was
    /// worked out under (put back under other rules, it could land on a blocked day).
    Done {
        id: u64,
        done: NaiveDate,
        before: BeforeDone,
        rule: crate::schedule::DayRule,
        ranges: Vec<crate::schedule::BlockedRange>,
    },
    /// Blocked dates removed: added back as they were, the same dates and label, everyone's
    /// schedule comes out as before. (A new row: the removed one is gone on every device.)
    RemovedBlocked {
        start: NaiveDate,
        end: NaiveDate,
        label: String,
        /// The ranges just like it that stayed: one like it that isn't among them, and that no Undo
        /// put back, was added again meanwhile (by hand, or from another device).
        others: Vec<u64>,
    },
}

/// The ids of the blocked ranges with these dates and this label.
fn alike(d: &Data, start: NaiveDate, end: NaiveDate, label: &str) -> Vec<u64> {
    d.blocked
        .iter()
        .filter(|b| b.start == start && b.end == end && b.label == label)
        .map(|b| b.id)
        .collect()
}

impl App {
    /// Loads the data from `store` (see [`Store::load`] for what happens to a file it can't read).
    pub fn open(store: Store) -> io::Result<App> {
        let (mut data, unreadable_file) = match store.load()? {
            Loaded::MovedAside(d, aside) => (d, Some(aside)),
            loaded => (loaded.into_data(), None),
        };
        // People in a saved list weren't just added: past Contacts and "You're set" (see
        // `settle_guide`). And "You're set" sums up what was just added: still open when the app
        // quit, it's behind you now, or it would stand in the way of the app weeks later. Both are
        // saved with the next change.
        data.settle_guide();
        data.guide.ready |= data.guide.import;
        Ok(App {
            store,
            data,
            unreadable_file,
            clock: crate::now_ms,
            undoable: HashMap::new(),
            last_token: 0,
            put_back: HashSet::new(),
        })
    }

    /// Uses `clock` for the time changes are stamped with, for tests.
    pub fn set_clock(&mut self, clock: fn() -> i64) {
        self.clock = clock;
    }

    pub fn data(&self) -> &Data {
        &self.data
    }

    pub fn view(&self, today: NaiveDate) -> View {
        let mut people: Vec<PersonView> = self
            .data
            .people
            .iter()
            .map(|p| (p, p.suggested_day(today)))
            .map(|(p, suggested)| {
                let suggested_earlier = suggested.filter(|d| *d < today);
                let earliest_done = p.earliest_done(today);
                // A day that changes something: after the last time in touch (Done on that day
                // again does nothing), and before today (it has its own answer).
                let first_another_day = earliest_done.succ_opt().unwrap_or(earliest_done);
                let yesterday = today.pred_opt().unwrap_or(today);
                PersonView {
                    person: p.clone(),
                    due: p.is_due(today),
                    suggested_earlier,
                    suggested_today: suggested == Some(today),
                    first_another_day,
                    another_day: (first_another_day <= yesterday).then(|| {
                        suggested_earlier
                            .unwrap_or(yesterday)
                            .clamp(first_another_day, yesterday)
                    }),
                }
            })
            .collect();
        people.sort_by_cached_key(|p| {
            (
                p.person.notification_date,
                p.person.name.to_lowercase(),
                p.person.id,
            )
        });
        View {
            today,
            people,
            blocked: self.data.blocked.clone(),
            settings: self.data.settings.clone(),
            guide_left: guide_left(&self.data.guide),
            notifications_declined: self.data.guide.notify_later >= 2,
            check_updates: self.data.check_updates,
            unreadable_file: self.unreadable_file.as_ref().map(|p| {
                // Shown in the app, where it may end up in a screenshot for a bug report.
                crate::hide_home(&p.display().to_string(), crate::home_dir().as_deref())
            }),
        }
    }

    /// Runs one command and saves. If the change can't be saved, it is undone, so what the app shows
    /// always matches the file.
    pub fn call(&mut self, cmd: &str, a: Value, today: NaiveDate) -> Result<Answer, ApiError> {
        // Catch up first, so the view is right even before the regular check has run today. Catching up
        // can always be worked out again, so if saving it fails the app keeps going and the next save
        // writes it.
        if self.data.catch_up(today) {
            let _ = self.store.save(&self.data);
        }
        let before = self.data.clone();
        let outcome = match self.apply(cmd, a, today) {
            Ok(outcome) => outcome,
            Err(e) => {
                self.data = before;
                return Err(e);
            }
        };
        self.data.settle_guide();
        self.data.stamp(&before, (self.clock)());
        if self.data != before {
            if let Err(e) = self.store.save(&self.data) {
                self.data = before;
                // The system's words go to the log; the window gets what to do.
                eprintln!("friends: couldn't save: {e}");
                return Err(ApiError::new(
                    ErrorKind::Storage,
                    "Couldn't save your changes. Check that there's free space, then try again.",
                ));
            }
        }
        // Only a change that was kept can be undone, and only one that changed something; an undo
        // that wasn't kept can be tried again.
        if let Some(used) = outcome.used {
            self.undoable.remove(&used);
        }
        if let Some(id) = outcome.put_back {
            self.put_back.insert(id);
        }
        // Only ranges still there can matter to an Undo still offered.
        let blocked = &self.data.blocked;
        self.put_back
            .retain(|id| blocked.iter().any(|b| b.id == *id));
        let mut undo_token = None;
        if let Some(change) = outcome.undoable {
            if self.data != before {
                self.last_token += 1;
                self.undoable
                    .insert(self.last_token, ((self.clock)(), change));
                let oldest = self.last_token.saturating_sub(UNDOABLE);
                self.undoable.retain(|t, _| *t > oldest);
                undo_token = Some(self.last_token);
            }
        }
        Ok(Answer {
            view: self.view(today),
            undo_token,
        })
    }

    fn apply(&mut self, cmd: &str, a: Value, today: NaiveDate) -> Result<Outcome, ApiError> {
        let invalid = |e: crate::model::Invalid| ApiError {
            kind: ErrorKind::Invalid,
            message: e.message,
            field: e.field,
        };
        let d = &mut self.data;
        let mut outcome = Outcome::default();
        match cmd {
            "get_view" => {
                args::<serde_json::Map<String, Value>>(cmd, a)?;
            }
            "add_person" => {
                let p: PersonArgs = args(cmd, a)?;
                d.add_person(&p.name, p.frequency_days, p.last_connected, today)
                    .map_err(invalid)?;
            }
            "add_people" => {
                let p: PeopleArgs = args(cmd, a)?;
                let ids = d
                    .add_people(&p.people, p.last_connected, today)
                    .map_err(invalid)?;
                let people = ids
                    .iter()
                    .filter_map(|id| d.person(*id))
                    .map(|p| (p.id, p.name.clone(), p.frequency_days, p.last_connected))
                    .collect();
                outcome.undoable = Some(Undoable::Added { people });
            }
            "notify_later" => {
                args::<serde_json::Map<String, Value>>(cmd, a)?;
                d.guide.notify_later = d.guide.notify_later.saturating_add(1);
            }
            "finish_guide" => {
                let p: GuideArgs = args(cmd, a)?;
                match p.step {
                    GuideStep::SignIn => d.guide.sign_in = true,
                    GuideStep::Import => d.guide.import = true,
                    // Only after Contacts: sent early (a stale window), it would hide the page
                    // that follows adding people.
                    GuideStep::Ready => d.guide.ready |= d.guide.import,
                }
            }
            "update_person" => {
                let p: UpdatePersonArgs = args(cmd, a)?;
                let last_connected = match p.last_connected {
                    Some(day) => day,
                    // An unknown id falls through to update_person, which reports it.
                    None => d.person(p.id).map_or(today, |x| x.last_connected),
                };
                d.update_person(p.id, &p.name, p.frequency_days, last_connected, today)
                    .map_err(invalid)?;
            }
            "delete_people" => {
                let p: IdsArgs = args(cmd, a)?;
                d.delete_people(&p.ids);
            }
            "mark_done" => {
                let p: DoneArgs = args(cmd, a)?;
                let before = d.person(p.id).map(BeforeDone::from);
                d.mark_done(p.id, p.on, today).map_err(invalid)?;
                if let (Some(before), Some(now)) = (before, d.person(p.id)) {
                    outcome.undoable = Some(Undoable::Done {
                        id: p.id,
                        done: now.last_connected,
                        before,
                        rule: d.settings.rule(),
                        ranges: sorted_ranges(d),
                    });
                }
            }
            "undo" => {
                let p: UndoArgs = args(cmd, a)?;
                let now = (self.clock)();
                let fresh = self
                    .undoable
                    .get(&p.token)
                    .filter(|(made, _)| now.saturating_sub(*made) <= UNDO_FOR_MS);
                match fresh.map(|(_, change)| change) {
                    None => return Err(ApiError::new(ErrorKind::Invalid, "That can't be undone.")),
                    Some(Undoable::Added { people }) => {
                        let changed = people.iter().find_map(|(id, name, days, last)| {
                            d.person(*id)
                                .filter(|p| {
                                    (&p.name, p.frequency_days, p.last_connected)
                                        != (name, *days, *last)
                                })
                                .map(|p| p.name.clone())
                        });
                        if let Some(name) = changed {
                            return Err(ApiError::new(
                                ErrorKind::Invalid,
                                format!("{name} changed since, so this can't be undone. Delete them instead."),
                            ));
                        }
                        let ids: Vec<u64> = people.iter().map(|(id, ..)| *id).collect();
                        d.delete_people(&ids);
                    }
                    Some(Undoable::Done {
                        id,
                        done,
                        before,
                        rule,
                        ranges,
                    }) => {
                        if *rule != d.settings.rule() || *ranges != sorted_ranges(d) {
                            let name = d.person(*id).map_or("them", |x| x.name.as_str());
                            return Err(ApiError::new(
                                ErrorKind::Invalid,
                                format!(
                                    "Your days or blocked dates changed since, so this can't be undone. Edit {name} instead."
                                ),
                            ));
                        }
                        d.undo_done(*id, *done, before, today).map_err(invalid)?;
                    }
                    Some(Undoable::RemovedBlocked {
                        start,
                        end,
                        label,
                        others,
                    }) => {
                        // Added again meanwhile (by hand, or from another device): back already.
                        let again = alike(d, *start, *end, label)
                            .into_iter()
                            .any(|id| !others.contains(&id) && !self.put_back.contains(&id));
                        if !again {
                            let id = d.add_blocked(*start, *end, label, today).map_err(invalid)?;
                            outcome.put_back = Some(id);
                        }
                    }
                }
                outcome.used = Some(p.token);
            }
            "add_blocked" => {
                let p: BlockedArgs = args(cmd, a)?;
                d.add_blocked(p.start, p.end, &p.label, today)
                    .map_err(invalid)?;
            }
            "delete_blocked" => {
                let p: IdArgs = args(cmd, a)?;
                let removed = d.blocked.iter().find(|b| b.id == p.id).cloned();
                if d.delete_blocked(p.id, today) {
                    if let Some(b) = removed {
                        outcome.undoable = Some(Undoable::RemovedBlocked {
                            others: alike(d, b.start, b.end, &b.label),
                            start: b.start,
                            end: b.end,
                            label: b.label,
                        });
                    }
                }
            }
            "set_day_toggle" => {
                let p: ToggleArgs = args(cmd, a)?;
                d.set_day_setting(p.day_toggle, p.custom_days, today)
                    .map_err(invalid)?;
            }
            "set_notifications" => {
                let p: OnArgs = args(cmd, a)?;
                d.set_notifications(p.on);
            }
            "set_check_updates" => {
                let p: OnArgs = args(cmd, a)?;
                d.check_updates = p.on;
            }
            _ => {
                return Err(ApiError::new(
                    ErrorKind::BadCall,
                    format!("unknown command: {cmd}"),
                ))
            }
        }
        Ok(outcome)
    }

    /// Reads a file of people to add (see [`crate::import`]): `{ fileName, data, names?, dayFirst? }`,
    /// with the file's bytes in base64. Changes nothing.
    pub fn read_file(&self, a: Value, today: NaiveDate) -> Result<FileRead, ApiError> {
        read_file(&self.data, a, today)
    }

    /// Adds the people picked in Contacts, in touch `today` (see [`Data::add_people`]), and answers
    /// with the view and the cards to write the app's link onto: (this device's card id, the
    /// person's `uid`) for each person added now (see [`crate::contacts`]).
    #[allow(clippy::type_complexity)]
    pub fn import_contacts(
        &mut self,
        people: Vec<NewPerson>,
        today: NaiveDate,
    ) -> Result<(View, Vec<(String, String)>), ApiError> {
        let last_id = self.data.last_id;
        let args = serde_json::json!({ "people": people, "lastConnected": today });
        let answer = self.call("add_people", args, today)?;
        // Contacts' adding offers no Undo (it writes onto the cards too): its slot isn't kept.
        if let Some(token) = answer.undo_token {
            self.undoable.remove(&token);
        }
        let view = answer.view;
        let links = self
            .data
            .people
            .iter()
            .filter(|p| p.id > last_id)
            .filter_map(|p| Some((p.contact.clone()?, p.uid.clone())))
            .collect();
        Ok((view, links))
    }

    /// Starts a sync with account `owner`: what to upload (see [`Data::sync_start`]). Saved, since a
    /// new account resets what was synced.
    /// A list that last synced with another account is that account's: it is saved to a copy next to
    /// the data file (`friends.json.other-account-<n>`) before it is cleared, so nothing is lost.
    /// When the cleared list can't be saved, nothing changes: the list and its undo history stay,
    /// and the copy is removed again (the data file still holds that list, as last saved).
    pub fn sync_start(&mut self, owner: &str) -> io::Result<Changes> {
        let copy = if self.data.belongs_to_another_account(owner) {
            Some(self.store.save_copy(&self.data, "other-account")?)
        } else {
            None
        };
        let before = self.data.clone();
        let changes = self.data.sync_start(owner);
        if let Err(e) = self.save_or_undo(before) {
            if let Some(copy) = copy {
                if let Err(e) = std::fs::remove_file(copy) {
                    eprintln!("friends: couldn't remove the copy of the list: {e}");
                }
            }
            return Err(e);
        }
        if copy.is_some() {
            // Nothing from the list put aside may be taken back into the new account's.
            self.undoable.clear();
            self.put_back.clear();
        }
        Ok(changes)
    }

    /// Leaves account `owner` (see [`Data::leave_account`]): the list goes with the account. `None`
    /// leaves whatever account the list is. A list that is another account's stays. When something
    /// never reached the account (see [`Data::has_unsent`]) and `keep_unsent`, the list is first
    /// saved to a copy next to the data file (`friends.json.signed-out-<n>`), so nothing is lost.
    /// Saved; when that fails nothing changes (and the copy is removed again). Returns whether the
    /// list was cleared.
    pub fn leave_account(&mut self, owner: Option<&str>, keep_unsent: bool) -> io::Result<bool> {
        if owner.is_some_and(|o| !self.data.belongs_to(o)) {
            return Ok(false);
        }
        let copy = if keep_unsent && self.data.has_unsent() {
            Some(self.store.save_copy(&self.data, "signed-out")?)
        } else {
            None
        };
        let before = self.data.clone();
        self.data.leave_account();
        if let Err(e) = self.save_or_undo(before) {
            if let Some(copy) = copy {
                if let Err(e) = std::fs::remove_file(copy) {
                    eprintln!("friends: couldn't remove the copy of the list: {e}");
                }
            }
            return Err(e);
        }
        // Nothing from the account's list may be taken back once it's gone.
        self.undoable.clear();
        self.put_back.clear();
        Ok(true)
    }

    /// The account took `sent` (see [`Data::sync_pushed`]).
    pub fn sync_pushed(&mut self, sent: &Changes) -> io::Result<()> {
        let before = self.data.clone();
        self.data.sync_pushed(sent);
        self.save_or_undo(before)
    }

    /// Whether leaving the account would lose something (see [`Data::has_unsent`]).
    pub fn has_unsent(&self) -> bool {
        self.data.has_unsent()
    }

    /// Whether a change here waits to upload.
    pub fn has_unsynced(&self) -> bool {
        self.data.has_unsynced()
    }

    /// Where the next download starts: the newest server change already taken in.
    pub fn sync_cursor(&self) -> i64 {
        self.data.sync.cursor
    }

    /// Takes in what the account sent, up to `cursor` (see [`Data::sync_pulled`]). Returns whether
    /// anything here changed, so the windows need the new view.
    pub fn sync_pulled(
        &mut self,
        got: &Changes,
        cursor: i64,
        today: NaiveDate,
    ) -> io::Result<bool> {
        let before = self.data.clone();
        let caught_up = self.data.catch_up(today);
        let changed = self.data.sync_pulled(got, cursor, today) || caught_up;
        self.data.settle_guide();
        self.save_or_undo(before)?;
        Ok(changed)
    }

    fn save_or_undo(&mut self, before: Data) -> io::Result<()> {
        if self.data != before {
            if let Err(e) = self.store.save(&self.data) {
                self.data = before;
                return Err(e);
            }
        }
        Ok(())
    }

    /// The regular check for a device that books reminders ahead instead of sending them as they
    /// come up (the iPhone app, which is stopped when it isn't on screen): push missed targets
    /// forward, and return the reminders to book, soonest first and at most [`MAX_PLANNED`] (none
    /// when notifications are off). The shell replaces everything it booked before with these.
    ///
    /// Reminders from earlier days count as sent: they were booked back then, or the person just
    /// shows in the list. Today's reminder is in the plan unless it was sent already; the shell
    /// leaves it out once its hour has passed. Saves when anything changed.
    pub fn plan_notifications(&mut self, today: NaiveDate) -> io::Result<Vec<Planned>> {
        let before = self.data.clone();
        self.data.catch_up(today);
        for person in &mut self.data.people {
            if person.notification_date < today {
                person.notified_for = Some(person.notification_date);
            }
        }
        self.save_or_undo(before)?;
        if !self.data.settings.notifications {
            return Ok(Vec::new());
        }
        let mut people: Vec<&Person> = self
            .data
            .people
            .iter()
            .filter(|p| p.notified_for != Some(p.notification_date))
            .collect();
        people.sort_by_cached_key(|p| (p.notification_date, p.name.to_lowercase(), p.id));
        Ok(people
            .into_iter()
            .take(MAX_PLANNED)
            .map(|p| Planned {
                person: p.id,
                date: p.notification_date,
                body: reminder_text(p),
            })
            .collect())
    }

    /// The Mac's regular check (at launch, then every minute, which also covers waking from sleep and
    /// the date changing at midnight): push missed targets forward, and return the people to send a
    /// notification for now (none when notifications are off). Saves when anything changed.
    pub fn tick(&mut self, today: NaiveDate) -> io::Result<Vec<Person>> {
        let before = self.data.clone();
        self.data.catch_up(today);
        let due = self.data.take_notifications(today);
        if self.data != before {
            if let Err(e) = self.store.save(&self.data) {
                self.data = before;
                return Err(e);
            }
        }
        Ok(if self.data.settings.notifications {
            due
        } else {
            Vec::new()
        })
    }
}

/// The menu bar list's window height, in points, for a list that needs `wanted`: between the least
/// (a short list isn't a sliver) and the most (past which the list scrolls). The browser preview's
/// frame takes the same answer, so both stay alike.
pub fn dropdown_height(wanted: f64) -> f64 {
    const LEAST: f64 = 220.0;
    // The window's height in tauri.conf.json, which it opens at.
    const MOST: f64 = 520.0;
    if wanted.is_finite() {
        wanted.clamp(LEAST, MOST)
    } else {
        MOST
    }
}
