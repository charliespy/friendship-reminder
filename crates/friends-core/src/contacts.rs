//! Adding people from the address book (Contacts on the Mac and iPhone), and the link between a
//! person and their contact card.
//!
//! The app reads only the names and web addresses on the cards. A person added from a card keeps
//! two links to it:
//! - this device's own id for the card ([`crate::model::Person::contact`]), which only works on
//!   this device and so is never synced, and
//! - a link written onto the card itself, [`link_url`] with the person's `uid`, labelled
//!   [`LINK_LABEL`]. The address book syncs the card (with iCloud), so every device can find the
//!   person's card by looking for it, and tapping it in Contacts opens the app.
//!
//! The shell reads and writes the cards; this module holds the rules.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::model::{squeeze, Data, MAX_NAME_CHARS};

/// The label of the link the app writes onto a card.
pub const LINK_LABEL: &str = "Friendship Reminder";

/// The start of a link to a person: the app's address, which opens it.
const LINK_PREFIX: &str = "io.github.charliespy.friends://person/";

/// The link to write onto the card of the person every device knows as `uid`.
pub fn link_url(uid: &str) -> String {
    format!("{LINK_PREFIX}{uid}")
}

/// The person a link on a card points at, if it's one of the app's links.
pub fn uid_in_link(url: &str) -> Option<&str> {
    url.strip_prefix(LINK_PREFIX).filter(|uid| !uid.is_empty())
}

/// A card as the shell reads it from the address book.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    /// This device's id for the card.
    pub id: String,
    /// The name the address book shows for the card.
    pub name: String,
    /// The web addresses on the card (where the app's link would be).
    #[serde(default)]
    pub links: Vec<String>,
}

/// A card as the picker shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    pub id: String,
    pub name: String,
    /// Already in the list: linked to this card here or on another device, or with the same name.
    pub added: bool,
}

/// The cards to offer, by name (cards without a name are left out), each marked when the person is
/// already in the list. Names are tidied the way the app stores them, and cut to fit.
pub fn choices(data: &Data, cards: Vec<Card>) -> Vec<Choice> {
    let contacts: HashSet<&str> = data
        .people
        .iter()
        .filter_map(|p| p.contact.as_deref())
        .collect();
    let uids: HashSet<&str> = data.people.iter().map(|p| p.uid.as_str()).collect();
    let names: HashSet<String> = data.people.iter().map(|p| fold(&p.name)).collect();
    let mut list: Vec<Choice> = cards
        .into_iter()
        .filter_map(|c| {
            let name: String = squeeze(&c.name).chars().take(MAX_NAME_CHARS).collect();
            let name = name.trim_end().to_string();
            if name.is_empty() {
                return None;
            }
            let added = contacts.contains(c.id.as_str())
                || c.links
                    .iter()
                    .filter_map(|l| uid_in_link(l))
                    .any(|uid| uids.contains(uid))
                || names.contains(&fold(&name));
            Some(Choice {
                id: c.id,
                name,
                added,
            })
        })
        .collect();
    list.sort_by_cached_key(|c| (c.name.to_lowercase(), c.id.clone()));
    list
}

/// Who the user just chose in the system's own contact sheets (sharing only some contacts with the
/// app), before the app shows anything.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Chosen {
    /// Nobody: the app shows its own list to pick from.
    Nobody,
    /// Everyone the app can see: the user has just shared only some contacts, and those are them.
    Everyone,
    /// These cards: just added to the ones shared.
    Cards(Vec<String>),
}

impl Chosen {
    /// Who was just chosen when the picker lists the cards the app sees `now`. `limited`: the app
    /// sees only some contacts. `just_shared_some`: the user answered Apple's question a moment ago
    /// by sharing only some. `before_trip`: the cards the app saw before a trip to Settings to share
    /// more, if it just made one.
    pub fn when_listing(
        limited: bool,
        just_shared_some: bool,
        before_trip: Option<&[String]>,
        now: &[String],
    ) -> Chosen {
        match before_trip {
            Some(before) => Chosen::shared_in_settings(before, now, limited),
            None if limited && just_shared_some => Chosen::Everyone,
            None => Chosen::Nobody,
        }
    }

    /// After a trip to Settings to share more: the cards the app sees `now` and didn't `before`
    /// were picked there, while the app still sees only some contacts (`still_limited`). If the
    /// user turned on full access instead, every card is new to the app but nobody was picked.
    pub fn shared_in_settings(before: &[String], now: &[String], still_limited: bool) -> Chosen {
        if !still_limited {
            return Chosen::Nobody;
        }
        let before: std::collections::HashSet<&String> = before.iter().collect();
        Chosen::Cards(
            now.iter()
                .filter(|id| !before.contains(id))
                .cloned()
                .collect(),
        )
    }
}

/// The cards to go straight to "how often" for: the ones just chosen (in the order the picker shows
/// them), leaving out people already in the list. Empty means the picker shows its list.
pub fn just_chosen(choices: &[Choice], chosen: &Chosen) -> Vec<String> {
    let cards: std::collections::HashSet<&String> = match chosen {
        Chosen::Cards(ids) => ids.iter().collect(),
        _ => Default::default(),
    };
    choices
        .iter()
        .filter(|c| !c.added)
        .filter(|c| match chosen {
            Chosen::Nobody => false,
            Chosen::Everyone => true,
            Chosen::Cards(_) => cards.contains(&c.id),
        })
        .map(|c| c.id.clone())
        .collect()
}

/// A name as compared for "already added": spacing and case don't count.
fn fold(name: &str) -> String {
    squeeze(name).to_lowercase()
}

/// The person (their id on this device) a link opened from a card points at: the app's own link
/// with the `uid` of someone in the list. Anything else (a sign-in address, someone deleted since)
/// is `None`.
pub fn person_in_link(data: &Data, url: &str) -> Option<u64> {
    let uid = uid_in_link(url)?;
    data.people.iter().find(|p| p.uid == uid).map(|p| p.id)
}

/// What a window is asked to show: a person a card's link opened the app on, or (from the Mac's
/// menu bar list) People or its Add person. Sent to the windows as `{"show": "person", "id": 3}`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "show", rename_all = "camelCase")]
pub enum Show {
    /// The person a card's link points at (their id on this device).
    Person { id: u64 },
    /// That the person a card's link points at isn't in the list on this device: removed, or (on a
    /// device just signed in) not synced down yet. The window says so without guessing which.
    MissingPerson,
    /// People: the menu bar list's "All 12 people…".
    People,
    /// People's Add person (the empty menu bar list's "Add people…").
    AddPerson,
}

impl Show {
    /// The pane the menu bar list asks Settings for: "people" or "addPerson".
    pub fn pane(name: &str) -> Option<Show> {
        match name {
            "people" => Some(Show::People),
            "addPerson" => Some(Show::AddPerson),
            _ => None,
        }
    }
}

/// What the links on a card (`urls`) show when one opened the app; `None` for a card without the
/// app's link.
pub fn link_shows(data: &Data, urls: &[&str]) -> Option<Show> {
    if !urls.iter().any(|u| uid_in_link(u).is_some()) {
        return None;
    }
    Some(match urls.iter().find_map(|u| person_in_link(data, u)) {
        Some(id) => Show::Person { id },
        None => Show::MissingPerson,
    })
}
