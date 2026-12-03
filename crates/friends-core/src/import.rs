//! Adding people from a file: a spreadsheet (CSV or TSV, Excel, OpenDocument) or a plain list of
//! names, one per line.
//!
//! The file is read on the device and never leaves it. [`read`] finds who's in it, and the app shows
//! them to tick before anyone is added (with `add_people`):
//! - **Names:** a column headed "Name" (or the like), or "First name" and "Last name" together; in
//!   a file without headings, the first column of words. The user can pick another column.
//! - **How often** (optional): a column headed "How often" or "Frequency", in words ("weekly",
//!   "every 2 months", "twice a year") or days. The app offers monthly to yearly, so each is taken
//!   to the nearest of those; anything else is monthly.
//! - **Last time in touch** (optional): a column headed "Last contacted", "Last seen" and the like.
//!   Without one, or for a date the app can't use, everyone counts as in touch today.

use std::collections::HashSet;
use std::io::Cursor;

use calamine::{open_workbook_auto_from_rs, DataType, Reader};
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::model::{sane_date, squeeze, Data, FREQUENCIES, MAX_NAME_CHARS};

/// The largest file read: far more than any list of friends takes.
pub const MAX_FILE_BYTES: usize = 5 * 1024 * 1024;

/// The most people one file may add.
pub const MAX_PEOPLE: usize = 1000;

/// How often for someone whose row doesn't say: monthly, as in Add person.
const DEFAULT_FREQUENCY: u32 = 30;

/// Which column holds the names, counting from 0; with `last`, `column` holds first names and
/// `last` the last names, joined with a space.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Names {
    pub column: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last: Option<usize>,
}

/// A way to read the names that the user can pick instead.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NameChoice {
    /// The column's heading, or "Column B" in a file without headings.
    pub label: String,
    pub names: Names,
}

/// Someone in the file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePerson {
    pub name: String,
    pub frequency_days: u32,
    /// The last time in touch the file gives, when it's one the app can use.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_connected: Option<NaiveDate>,
    /// Someone with this name is in the list already.
    pub added: bool,
}

/// What the app found in a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRead {
    /// Where the names come from.
    pub names: Names,
    /// The other ways to read the names, to pick from (empty when there's only one column).
    pub name_choices: Vec<NameChoice>,
    /// The heading of the column "how often" comes from, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frequency_column: Option<String>,
    /// The heading of the column the last time in touch comes from, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_column: Option<String>,
    /// Everyone in the file, in its order, each once.
    pub people: Vec<FilePerson>,
    /// Rows left out because their name came earlier in the file.
    pub repeated: usize,
}

/// How to read a file.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Options {
    /// The names the user picked; none: the app works it out.
    pub names: Option<Names>,
    /// Dates like 03/04/2025 put the day first (as where the user lives), unless the file shows
    /// otherwise (a 13 or more where the month would be).
    pub day_first: bool,
}

/// A file that can't be used, and why, in words for the user.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unreadable(pub String);

fn unreadable<T>(message: impl Into<String>) -> Result<T, Unreadable> {
    Err(Unreadable(message.into()))
}

/// A cell, as the file holds it.
#[derive(Debug, Clone, PartialEq)]
enum Cell {
    Text(String),
    Number(f64),
    Date(NaiveDate),
    Empty,
}

impl Cell {
    fn text(&self) -> Option<&str> {
        match self {
            Cell::Text(t) => Some(t),
            _ => None,
        }
    }

    fn is_empty(&self) -> bool {
        matches!(self, Cell::Empty)
    }
}

/// What a column's heading says it holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Heading {
    Name,
    First,
    Last,
    Frequency,
    LastContact,
    Other,
}

/// Reads `bytes`, the file called `file_name`, against the list in `data` (to mark people in it
/// already). `today` is the latest last time in touch a file may give.
pub fn read(
    file_name: &str,
    bytes: &[u8],
    data: &Data,
    today: NaiveDate,
    options: Options,
) -> Result<FileRead, Unreadable> {
    if bytes.len() > MAX_FILE_BYTES {
        return unreadable("That file is over 5 MB. Pick a smaller one.");
    }
    if bytes.iter().all(u8::is_ascii_whitespace) {
        return unreadable("That file is empty.");
    }
    let rows: Vec<Vec<Cell>> = cells(file_name, bytes)?
        .into_iter()
        .filter(|row| row.iter().any(|c| !c.is_empty()))
        .collect();
    if rows.is_empty() {
        return unreadable("That file is empty.");
    }
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    let cell = |row: &[Cell], i: usize| row.get(i).cloned().unwrap_or(Cell::Empty);

    // The first row is headings when any of them is one the app knows.
    let first: Vec<Heading> = (0..width)
        .map(|i| cell(&rows[0], i).text().map_or(Heading::Other, heading))
        .collect();
    let headed = first.iter().any(|h| *h != Heading::Other);
    let (labels, body): (Vec<String>, &[Vec<Cell>]) = if headed {
        let labels = (0..width)
            .map(|i| match cell(&rows[0], i) {
                Cell::Text(t) if !t.is_empty() => t,
                _ => column_letter(i),
            })
            .collect();
        (labels, &rows[1..])
    } else {
        ((0..width).map(column_letter).collect(), &rows[..])
    };
    let headings: Vec<Heading> = if headed {
        first
    } else {
        vec![Heading::Other; width]
    };
    let column = |i: usize| body.iter().map(move |row| cell(row, i));
    // Columns that hold words, not only numbers or dates: where names can be.
    let wordy: Vec<bool> = (0..width)
        .map(|i| column(i).any(|c| c.text().is_some_and(|t| t.chars().any(char::is_alphabetic))))
        .collect();

    let find = |want: Heading| headings.iter().position(|h| *h == want);
    let first_last = match (find(Heading::First), find(Heading::Last)) {
        (Some(f), Some(l)) => Some(Names {
            column: f,
            last: Some(l),
        }),
        (Some(f), None) => Some(Names {
            column: f,
            last: None,
        }),
        _ => None,
    };
    let found = find(Heading::Name)
        .map(|column| Names { column, last: None })
        .or(first_last)
        .or_else(|| {
            wordy
                .iter()
                .position(|w| *w)
                .map(|column| Names { column, last: None })
        });
    let in_file = |n: &Names| n.column < width && n.last.is_none_or(|l| l < width);
    let Some(names) = options.names.filter(in_file).or(found) else {
        return unreadable("Couldn't find any names in that file.");
    };

    let mut name_choices: Vec<NameChoice> = Vec::new();
    if let Some(Names {
        column: f,
        last: Some(l),
    }) = first_last
    {
        name_choices.push(NameChoice {
            label: format!("{} + {}", labels[f], labels[l]),
            names: Names {
                column: f,
                last: Some(l),
            },
        });
    }
    // Two columns of words and no headings: maybe "Chen, Maya", a last name then a first.
    if !headed && width == 2 && wordy[0] && wordy[1] {
        name_choices.push(NameChoice {
            label: format!("{} + {}", labels[1], labels[0]),
            names: Names {
                column: 1,
                last: Some(0),
            },
        });
    }
    for (i, label) in labels.iter().enumerate() {
        if wordy[i] {
            name_choices.push(NameChoice {
                label: label.clone(),
                names: Names {
                    column: i,
                    last: None,
                },
            });
        }
    }
    if !name_choices.iter().any(|c| c.names == names) {
        name_choices.push(NameChoice {
            label: labels[names.column].clone(),
            names,
        });
    }

    let used = |i: usize| i == names.column || names.last == Some(i);
    // How often: the column headed so, or in a file without headings, one that's mostly the words
    // for it (plain numbers there could be anything: ages, phone numbers).
    let frequency = find(Heading::Frequency).filter(|i| !used(*i)).or_else(|| {
        (!headed)
            .then(|| {
                (0..width).find(|i| {
                    !used(*i) && mostly(column(*i), |c| c.text().and_then(frequency_days).is_some())
                })
            })
            .flatten()
    });
    // The last time in touch: only a column headed so (a date column could be a birthday).
    let last = find(Heading::LastContact).filter(|i| !used(*i));
    let day_first = last.map_or(options.day_first, |i| {
        day_first(
            column(i).filter_map(|c| c.text().map(str::to_string)),
            options.day_first,
        )
    });

    // How often and the last time in touch aren't names, unless the user said so.
    name_choices.retain(|c| {
        c.names == names || (Some(c.names.column) != frequency && Some(c.names.column) != last)
    });
    if name_choices.len() < 2 {
        name_choices.clear();
    }

    let listed: HashSet<String> = data.people.iter().map(|p| fold(&p.name)).collect();
    let mut seen = HashSet::new();
    let mut people = Vec::new();
    let mut repeated = 0;
    for row in body {
        let part = |i: usize| match cell(row, i) {
            Cell::Text(t) => t,
            _ => String::new(),
        };
        let whole = match names.last {
            Some(l) => format!("{} {}", part(names.column), part(l)),
            None => part(names.column),
        };
        let name: String = squeeze(&whole).chars().take(MAX_NAME_CHARS).collect();
        let name = name.trim_end().to_string();
        // Blank, or no letters at all ("---", a total): nobody.
        if !name.chars().any(char::is_alphabetic) {
            continue;
        }
        if !seen.insert(fold(&name)) {
            repeated += 1;
            continue;
        }
        if people.len() == MAX_PEOPLE {
            return unreadable(format!(
                "That file has more than {MAX_PEOPLE} people. Split it into smaller files, and add them one at a time."
            ));
        }
        let frequency_days = frequency
            .and_then(|i| match cell(row, i) {
                Cell::Text(t) => frequency_days(&t).or_else(|| plain_days(&t)),
                Cell::Number(n) => days_to_frequency(n),
                _ => None,
            })
            .unwrap_or(DEFAULT_FREQUENCY);
        let last_connected = last
            .and_then(|i| match cell(row, i) {
                Cell::Date(d) => Some(d),
                Cell::Text(t) => date(&t, day_first, today),
                _ => None,
            })
            .filter(|d| sane_date(*d) && *d <= today);
        people.push(FilePerson {
            added: listed.contains(&fold(&name)),
            name,
            frequency_days,
            last_connected,
        });
    }
    if people.is_empty() {
        return unreadable(if body.is_empty() {
            "There's nobody in that file, only headings."
        } else {
            "Couldn't find any names in that file."
        });
    }
    Ok(FileRead {
        names,
        name_choices,
        frequency_column: frequency.map(|i| labels[i].clone()),
        last_column: last.map(|i| labels[i].clone()),
        people,
        repeated,
    })
}

/// Names compared the way the list compares them: spacing tidied, case ignored.
fn fold(name: &str) -> String {
    squeeze(name).to_lowercase()
}

/// "Column A", "Column B", … "Column AA", as a spreadsheet names them.
fn column_letter(mut i: usize) -> String {
    let mut letters = Vec::new();
    loop {
        letters.push(char::from(b'A' + u8::try_from(i % 26).unwrap_or(0)));
        if i < 26 {
            break;
        }
        i = i / 26 - 1;
    }
    letters.reverse();
    format!("Column {}", letters.into_iter().collect::<String>())
}

/// Whether at least half of the cells that aren't empty pass `test` (and there's at least one).
fn mostly(cells: impl Iterator<Item = Cell>, test: impl Fn(&Cell) -> bool) -> bool {
    let (mut all, mut yes) = (0, 0);
    for c in cells.filter(|c| !c.is_empty()) {
        all += 1;
        if test(&c) {
            yes += 1;
        }
    }
    all > 0 && yes * 2 >= all
}

/// The words of a heading or value: lower case, letters and digits only, single spaces.
fn words(text: &str) -> String {
    let plain: String = text
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    squeeze(&plain)
}

/// What a column's heading says it holds.
fn heading(text: &str) -> Heading {
    let h = words(text);
    match h.as_str() {
        "name" | "names" | "full name" | "fullname" | "display name" | "contact"
        | "contact name" | "person" | "friend" | "friends" | "friend name" | "who" => Heading::Name,
        "first name" | "first" | "firstname" | "given name" | "forename" => Heading::First,
        "last name" | "lastname" | "surname" | "family name" => Heading::Last,
        "frequency" | "how often" | "interval" | "cadence" | "every" | "remind every"
        | "reminder" | "contact frequency" | "catch up every" => Heading::Frequency,
        "date" | "last" => Heading::Other,
        _ if h.contains("how often") || h.contains("frequency") => Heading::Frequency,
        // "Last contacted", "Date last seen", "Last time in touch"; never "Last Modified Date" or
        // "Last Login Time", which are about the record, not the person.
        _ if h.split(' ').any(|w| w == "last")
            && h.split(' ').any(|w| {
                ["met", "meet", "saw", "seen", "heard"].contains(&w)
                    || [
                        "contact", "touch", "spoke", "talk", "catch", "connect", "call", "visit",
                        "chat",
                    ]
                    .iter()
                    .any(|k| w.starts_with(k))
            }) =>
        {
            Heading::LastContact
        }
        _ => Heading::Other,
    }
}

/// How often the app offers for `days`: the least often that's still about as often (so every 2
/// months is monthly, and 12 months yearly), and monthly for anything more often than that, since
/// monthly is the most often the app reminds.
fn days_to_frequency(days: f64) -> Option<u32> {
    if !days.is_finite() || days <= 0.0 {
        return None;
    }
    let about = days * 1.1;
    Some(
        FREQUENCIES
            .iter()
            .copied()
            .rfind(|f| f64::from(*f) <= about)
            .unwrap_or(FREQUENCIES[0]),
    )
}

/// A number of days on its own ("14"), as a column headed "How often" may hold.
fn plain_days(text: &str) -> Option<u32> {
    text.trim().parse::<f64>().ok().and_then(days_to_frequency)
}

/// How often, in words: "weekly", "every 2 weeks", "once a month", "3 times a year", "Quarterly".
fn frequency_days(text: &str) -> Option<u32> {
    let w = words(text);
    let days = match w.as_str() {
        "daily" | "every day" => 1.0,
        "weekly" | "every week" | "once a week" => 7.0,
        "fortnightly" | "biweekly" | "every other week" => 14.0,
        "monthly" | "every month" | "once a month" => 30.0,
        "bimonthly" | "every other month" => 60.0,
        "quarterly" | "every quarter" | "once a quarter" => 90.0,
        "twice a year" | "biannually" | "biannual" | "semiannually" | "semiannual"
        | "semi annually" | "semi annual" | "half yearly" | "every half year" => 180.0,
        "yearly" | "annually" | "annual" | "every year" | "once a year" => 365.0,
        _ => counted(&w)?,
    };
    days_to_frequency(days)
}

/// "every 2 weeks", "3 months", "every six months", "2 times a year", "twice a month", "4x per year".
fn counted(w: &str) -> Option<f64> {
    let parts: Vec<&str> = w.split(' ').filter(|p| *p != "every").collect();
    let number = |p: &str| -> Option<f64> {
        let n = match p {
            "a" | "an" | "one" | "once" => 1.0,
            "two" | "twice" | "other" => 2.0,
            "three" | "thrice" => 3.0,
            "four" => 4.0,
            "five" => 5.0,
            "six" => 6.0,
            "seven" => 7.0,
            "eight" => 8.0,
            "nine" => 9.0,
            "ten" => 10.0,
            "eleven" => 11.0,
            "twelve" => 12.0,
            _ => p.strip_suffix('x').unwrap_or(p).parse().ok()?,
        };
        Some(n)
    };
    let unit = |p: &str| -> Option<f64> {
        Some(match p {
            "day" | "days" | "d" => 1.0,
            "week" | "weeks" | "wk" | "wks" | "w" => 7.0,
            "month" | "months" | "mo" | "mos" | "m" => 30.0,
            "year" | "years" | "yr" | "yrs" | "y" => 365.0,
            _ => return None,
        })
    };
    match parts.as_slice() {
        // "2 weeks", "every 3 months"
        [n, u] => Some(number(n)? * unit(u)?),
        // "every week"
        [u] => unit(u),
        // "twice a year", "4x per year", "once a month"
        [n, "a" | "an" | "per" | "each" | "every", u] => Some(unit(u)? / number(n)?),
        // "3 times a year", "2 times per month"
        [n, "times" | "x", "a" | "an" | "per" | "each" | "every", u] => Some(unit(u)? / number(n)?),
        _ => None,
    }
}

/// Whether the column's dates put the day first: a first number over 12 says so, a second one over
/// 12 says the month comes first; otherwise `default`.
fn day_first(texts: impl Iterator<Item = String>, default: bool) -> bool {
    for t in texts {
        if let Some((a, b, _)) = numeric_date(&t) {
            if a > 12 && b <= 12 {
                return true;
            }
            if b > 12 && a <= 12 {
                return false;
            }
        }
    }
    default
}

/// "03/04/2025", "3.4.25", "3-4-2025": the three numbers, when the year comes last.
fn numeric_date(text: &str) -> Option<(u32, u32, i32)> {
    let t = text.trim();
    let parts: Vec<&str> = t.split(['/', '.', '-']).collect();
    let [a, b, y] = parts.as_slice() else {
        return None;
    };
    if a.len() > 2 || b.len() > 2 || !(y.len() == 2 || y.len() == 4) {
        return None;
    }
    Some((a.parse().ok()?, b.parse().ok()?, y.parse().ok()?))
}

/// A date written out: "2025-03-04", "03/04/2025" (day first or not), "4 March 2025",
/// "Mar 4, 2025", "4-Mar-25"; a time after it is left off.
fn date(text: &str, day_first: bool, today: NaiveDate) -> Option<NaiveDate> {
    let t = text.trim();
    // "2025-03-04T10:00:00" or "2025-03-04 10:00": the date part.
    let t = t
        .split(['T', ' '])
        .next()
        .filter(|d| d.len() == 10 && d.as_bytes()[..4].iter().all(u8::is_ascii_digit))
        .unwrap_or(t);
    // Year first, written in full.
    if t.len() >= 8 && t.as_bytes()[..4].iter().all(u8::is_ascii_digit) {
        for f in ["%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d"] {
            if let Ok(d) = NaiveDate::parse_from_str(t, f) {
                return Some(d);
            }
        }
    }
    if let Some((a, b, y)) = numeric_date(t) {
        let (day, month) = if day_first { (a, b) } else { (b, a) };
        return NaiveDate::from_ymd_opt(full_year(y, today), month, day);
    }
    // Words: ordinals and commas don't matter ("March 4th, 2025").
    let plain = squeeze(
        &t.replace(',', " ")
            .split(' ')
            .map(|w| {
                let digits = w.trim_end_matches(|c: char| c.is_ascii_alphabetic());
                if !digits.is_empty()
                    && digits.chars().all(|c| c.is_ascii_digit())
                    && ["st", "nd", "rd", "th"].contains(&&w[digits.len()..])
                {
                    digits.to_string()
                } else {
                    w.to_string()
                }
            })
            .collect::<Vec<_>>()
            .join(" "),
    );
    let short_year = plain
        .rsplit([' ', '-'])
        .next()
        .is_some_and(|y| y.len() == 2);
    if short_year {
        for f in ["%d %B %y", "%B %d %y", "%d-%b-%y"] {
            if let Ok(d) = NaiveDate::parse_from_str(&plain, f) {
                return NaiveDate::from_ymd_opt(
                    full_year(d.year() % 100, today),
                    d.month(),
                    d.day(),
                );
            }
        }
        return None;
    }
    ["%d %B %Y", "%B %d %Y", "%d-%b-%Y"]
        .iter()
        .find_map(|f| NaiveDate::parse_from_str(&plain, f).ok())
}

/// A two-digit year as the century it most likely means: this one, unless that's in the future.
fn full_year(y: i32, today: NaiveDate) -> i32 {
    if y >= 100 {
        return y;
    }
    let century = today.year() / 100 * 100;
    if century + y > today.year() {
        century - 100 + y
    } else {
        century + y
    }
}

/// The cells of the file, by row.
fn cells(file_name: &str, bytes: &[u8]) -> Result<Vec<Vec<Cell>>, Unreadable> {
    let kind = file_name
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default();
    match kind.as_str() {
        "xlsx" | "xlsm" | "xls" | "xlsb" | "ods" => workbook(bytes),
        "csv" => text(bytes, b"\t;,|", true),
        "tsv" | "tab" => text(bytes, b"\t", true),
        // A name often holds a comma ("Ben Okoro, Jr."), but almost never a tab, a semicolon or a
        // bar, so those count even on one row (Excel's "Text (Tab delimited)" saves a `.txt`).
        "txt" | "text" => text(bytes, b"\t;|", false),
        "numbers" => unreadable(
            "Numbers files can't be read. In Numbers, choose File › Export To › CSV, then pick that file.",
        ),
        "vcf" | "vcard" => unreadable(
            "That's a contact card. Open it in Contacts first, then use Add from Contacts.",
        ),
        // Saved without a known ending: a spreadsheet is a zip file (Excel's .xlsx, .ods) or starts
        // like Excel's old files; anything else is read as text.
        _ if bytes.starts_with(b"PK") || bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) => {
            workbook(bytes)
        }
        _ if bytes.contains(&0) && !bytes.starts_with(&[0xFF, 0xFE]) && !bytes.starts_with(&[0xFE, 0xFF]) => {
            unreadable("Pick a CSV or Excel file.")
        }
        _ => text(bytes, b"\t;|", false),
    }
}

fn workbook(bytes: &[u8]) -> Result<Vec<Vec<Cell>>, Unreadable> {
    let Ok(mut book) = open_workbook_auto_from_rs(Cursor::new(bytes)) else {
        return unreadable(
            "Couldn't read that spreadsheet. Try saving it as CSV, then pick that file.",
        );
    };
    // The first sheet with anything in it.
    for (_, range) in book.worksheets() {
        let rows: Vec<Vec<Cell>> = range
            .rows()
            .map(|row| {
                row.iter()
                    .map(|c| match c {
                        calamine::Data::String(s) => text_cell(s),
                        #[allow(clippy::cast_precision_loss)]
                        calamine::Data::Int(n) => Cell::Number(*n as f64),
                        calamine::Data::Float(n) => Cell::Number(*n),
                        calamine::Data::DateTime(_) | calamine::Data::DateTimeIso(_) => {
                            c.as_date().map_or(Cell::Empty, Cell::Date)
                        }
                        calamine::Data::Bool(b) => Cell::Text(b.to_string()),
                        _ => Cell::Empty,
                    })
                    .collect()
            })
            .collect();
        if rows.iter().flatten().any(|c| !c.is_empty()) {
            return Ok(rows);
        }
    }
    unreadable("That file is empty.")
}

fn text_cell(s: &str) -> Cell {
    let t = s.trim();
    if t.is_empty() {
        Cell::Empty
    } else {
        Cell::Text(t.to_string())
    }
}

/// A text file: CSV, TSV, or one name per line, in UTF-8, UTF-16 (as Excel's "Unicode Text"
/// saves) or, failing those, Windows' Western encoding (as Excel on Windows saves CSV). `trusted`:
/// the separators that always count, because the file's name says its columns are split by them
/// (`named`: a `.csv`, a `.tsv`) or because a name almost never holds them (a tab, a semicolon
/// or a bar in a `.txt`).
fn text(bytes: &[u8], trusted: &[u8], named: bool) -> Result<Vec<Vec<Cell>>, Unreadable> {
    let decoded = if let Some((encoding, bom)) = encoding_rs::Encoding::for_bom(bytes) {
        encoding.decode_without_bom_handling(&bytes[bom..]).0
    } else if let Ok(s) = std::str::from_utf8(bytes) {
        s.into()
    } else {
        encoding_rs::WINDOWS_1252
            .decode_without_bom_handling(bytes)
            .0
    };
    if decoded.contains('\0') {
        return unreadable("Pick a CSV or Excel file.");
    }
    // One column: a separator the text can't hold (it has no NUL, checked above).
    let delimiter = delimiter(&decoded, trusted, named).unwrap_or(b'\0');
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .delimiter(delimiter)
        .from_reader(decoded.as_bytes());
    let mut rows = Vec::new();
    for record in reader.records() {
        let Ok(record) = record else {
            return unreadable("Couldn't read that file. Check it's a CSV or Excel file.");
        };
        rows.push(record.iter().map(text_cell).collect());
    }
    Ok(rows)
}

/// What separates the columns: the one of comma, semicolon (as Excel saves CSV where a comma is the
/// decimal point), tab and bar that comes up the same number of times on the most rows, and when the
/// file's name says which (`named`), a `trusted` one first. A list with none of them has one column.
/// Unless it is `trusted` (every separator in a `.csv`, only the tab in a `.tsv`, all but the comma
/// elsewhere), a separator counts only when it is on more than half the rows (and at least two) or
/// splits the first row into headings the app knows: in a list of names where only a few have a
/// comma ("Ben Okoro, Jr."), it is part of the names.
fn delimiter(text: &str, trusted: &[u8], named: bool) -> Option<u8> {
    if text.trim().is_empty() {
        return None;
    }
    // A separator the file's name trusts comes before one it doesn't, then the higher score. A tab,
    // a semicolon or a bar in a `.txt` always counts, but a comma on more rows still beats it.
    let mut best = ((false, 0), None);
    // Tab first: a tie (a TSV whose names have commas, "Chen, Maya") goes to it.
    for d in *b"\t;,|" {
        let rows = rows(text, d, 20);
        let Some(first) = rows.first() else {
            // Nothing but separators: no names, so the file is empty.
            if text.contains(char::from(d)) {
                return Some(d);
            }
            continue;
        };
        let counts: Vec<usize> = rows.iter().map(|r| row_cells(r, d).len() - 1).collect();
        let on = counts.iter().filter(|c| **c > 0).count();
        let headings = row_cells(first, d);
        let headed = headings.len() > 1 && headings.iter().any(|h| heading(h) != Heading::Other);
        if !trusted.contains(&d) && (on < 2 || on * 2 <= rows.len()) && !headed {
            continue;
        }
        let top = counts.iter().copied().max().unwrap_or(0);
        // The rows that have the most common non-zero count.
        let score = (1..=top)
            .map(|n| counts.iter().filter(|c| **c == n).count())
            .max()
            .unwrap_or(0);
        let rank = (score > 0 && named && trusted.contains(&d), score);
        if rank > best.0 {
            best = (rank, Some(d));
        }
    }
    best.1
}

/// The first `most` rows of `text`, with columns separated by `d`, that aren't blank: a row of only
/// separators (`,,`, as a spreadsheet with an empty top row saves) is blank too.
fn rows(text: &str, d: u8, most: usize) -> Vec<&str> {
    split(text, d, Some(most))
}

/// The cells of `row`, separated by `d`.
fn row_cells(row: &str, d: u8) -> Vec<&str> {
    split(row, d, None)
}

/// `text` split as a CSV reader splits it, with columns separated by `d`: into rows (at a line
/// feed, a carriage return or both), the first `rows` that have a cell that isn't blank, or else (`None`) into cells
/// (at each `d`). Neither splits inside quotes. A quote starts a quoted part only at the start of a cell (`Dr. "Ana"`
/// has none), and two quotes inside one are a quote, not its end (`"He said ""hi"", then left"`).
fn split(text: &str, d: u8, rows: Option<usize>) -> Vec<&str> {
    let into_rows = rows.is_some();
    let most = rows.unwrap_or(usize::MAX);
    // Keeps a part (but not a row whose cells are all blank), and says whether that's all the rows
    // wanted.
    fn keep<'a>(
        parts: &mut Vec<&'a str>,
        part: &'a str,
        d: u8,
        into_rows: bool,
        most: usize,
    ) -> bool {
        if !into_rows
            || split(part, d, None)
                .iter()
                .any(|c| !c.trim().trim_matches('"').trim().is_empty())
        {
            parts.push(part);
        }
        parts.len() == most
    }
    let bytes = text.as_bytes();
    let mut parts = Vec::new();
    let mut quoted = false;
    let mut start = 0;
    let mut cell = 0;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if quoted {
            if b == b'"' {
                if bytes.get(i + 1) == Some(&b'"') {
                    i += 1;
                } else {
                    quoted = false;
                }
            }
        } else if b == b'"' && i == cell {
            quoted = true;
        } else if b == d {
            cell = i + 1;
            if !into_rows {
                keep(&mut parts, &text[start..i], d, into_rows, most);
                start = i + 1;
            }
        } else if into_rows && (b == b'\n' || b == b'\r') {
            if keep(&mut parts, &text[start..i], d, into_rows, most) {
                return parts;
            }
            start = i + 1;
            cell = i + 1;
        }
        i += 1;
    }
    keep(&mut parts, &text[start..], d, into_rows, most);
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn column_letters_are_a_spreadsheets() {
        assert_eq!(column_letter(0), "Column A");
        assert_eq!(column_letter(25), "Column Z");
        assert_eq!(column_letter(26), "Column AA");
        assert_eq!(column_letter(27), "Column AB");
    }

    #[test]
    fn how_often_in_words() {
        let cases = [
            ("Monthly", Some(30)),
            ("weekly", Some(30)),
            ("every 2 weeks", Some(30)),
            ("Every three months", Some(90)),
            ("quarterly", Some(90)),
            ("twice a year", Some(180)),
            ("every 6 months", Some(180)),
            ("Twice a Year", Some(180)),
            ("yearly", Some(365)),
            ("once a year", Some(365)),
            ("annually", Some(365)),
            ("4 times a year", Some(90)),
            ("4x per year", Some(90)),
            ("2 months", Some(30)),
            ("12 months", Some(365)),
            ("3 times a year", Some(90)),
            ("every 11 months", Some(180)),
            ("every year", Some(365)),
            ("3 yrs", Some(365)),
            ("soon", None),
            ("", None),
            ("14", None),
        ];
        for (text, days) in cases {
            assert_eq!(frequency_days(text), days, "{text}");
        }
        assert_eq!(plain_days("14"), Some(30));
        assert_eq!(plain_days("120"), Some(90));
        assert_eq!(plain_days("0"), None);
    }

    #[test]
    fn headings() {
        assert_eq!(heading("Name"), Heading::Name);
        assert_eq!(heading("First Name"), Heading::First);
        assert_eq!(heading("Given Name"), Heading::First);
        assert_eq!(heading("Family Name"), Heading::Last);
        assert_eq!(heading("Last Name"), Heading::Last);
        assert_eq!(heading("How often?"), Heading::Frequency);
        assert_eq!(heading("Contact frequency"), Heading::Frequency);
        assert_eq!(heading("Last contacted"), Heading::LastContact);
        assert_eq!(heading("Last time in touch"), Heading::LastContact);
        assert_eq!(heading("Date last seen"), Heading::LastContact);
        assert_eq!(heading("Last"), Heading::Other);
        assert_eq!(heading("Last Modified Date"), Heading::Other);
        assert_eq!(heading("Last Login Time"), Heading::Other);
        assert_eq!(heading("Last metadata"), Heading::Other);
        assert_eq!(heading("Birthday"), Heading::Other);
        assert_eq!(heading("Phone"), Heading::Other);
    }

    #[test]
    fn dates() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 2).unwrap();
        let d = |y, m, day| NaiveDate::from_ymd_opt(y, m, day);
        assert_eq!(date("2025-03-04", false, today), d(2025, 3, 4));
        assert_eq!(date("2025-03-04T10:00:00", false, today), d(2025, 3, 4));
        assert_eq!(date("2025-03-04 10:00", false, today), d(2025, 3, 4));
        assert_eq!(date("03/04/2025", true, today), d(2025, 4, 3));
        assert_eq!(date("03/04/2025", false, today), d(2025, 3, 4));
        assert_eq!(date("3.4.25", true, today), d(2025, 4, 3));
        assert_eq!(date("4 March 2025", false, today), d(2025, 3, 4));
        assert_eq!(date("March 4th, 2025", false, today), d(2025, 3, 4));
        assert_eq!(date("Mar 4, 2025", false, today), d(2025, 3, 4));
        assert_eq!(date("4-Mar-25", false, today), d(2025, 3, 4));
        assert_eq!(date("4-Mar-99", false, today), d(1999, 3, 4));
        assert_eq!(date("last spring", false, today), None);
        assert_eq!(date("31/02/2025", true, today), None);
    }

    #[test]
    fn a_column_of_dates_shows_which_comes_first() {
        let texts = |v: &[&str]| {
            v.iter()
                .map(|s| s.to_string())
                .collect::<Vec<_>>()
                .into_iter()
        };
        assert!(day_first(texts(&["03/04/2025", "25/04/2025"]), false));
        assert!(!day_first(texts(&["03/04/2025", "04/25/2025"]), true));
        assert!(day_first(texts(&["03/04/2025"]), true));
        assert!(!day_first(texts(&["03/04/2025"]), false));
    }

    /// The separator of a `.txt` file, which may be a list of names, or a tab-separated export.
    fn delimiter_txt(text: &str) -> Option<u8> {
        delimiter(text, b"\t;|", false)
    }

    #[test]
    fn delimiters() {
        assert_eq!(delimiter_txt("Name,How often\nMaya,Monthly\n"), Some(b','));
        assert_eq!(delimiter_txt("Name;How often\nMaya;Monthly\n"), Some(b';'));
        assert_eq!(
            delimiter_txt("Name\tHow often\nMaya\tMonthly\n"),
            Some(b'\t')
        );
        // A comma inside quotes isn't a column.
        assert_eq!(delimiter_txt("Name;Note\n\"Chen, Maya\";hi\n"), Some(b';'));
        assert_eq!(delimiter_txt("Maya Chen\nTheo Marsh\n"), None);
        // A comma on a few lines is part of a name; on more than half, or in headings, a column.
        assert_eq!(
            delimiter_txt("Ana Torres\nBen Okoro, Jr.\nCleo Park\n"),
            None
        );
        assert_eq!(delimiter_txt("Ana Torres\nBen Okoro, Jr.\n"), None);
        assert_eq!(
            delimiter_txt("Ben Okoro, Jr.\nAna Torres\nCleo Park\n"),
            None
        );
        assert_eq!(
            delimiter_txt("Name,Email\nAna Torres\nBen Okoro\n"),
            Some(b',')
        );
        assert_eq!(
            delimiter_txt("Ana,ana@example.com\nBen,ben@example.com,555\nCleo\n"),
            Some(b',')
        );
        // A line break inside quotes doesn't end a row.
        assert_eq!(
            delimiter_txt("Ana Torres,\"1 Main St\nSpringfield\",Yearly\nBen Okoro,\"2 Oak Ave\nRiverside\",Monthly\nCleo,,\n"),
            Some(b',')
        );
        // Lines that end in a carriage return alone, as old Excel for Mac saves them.
        assert_eq!(
            delimiter_txt("Ana Torres\rBen Okoro, Jr.\rCleo Park\r"),
            None
        );
        assert_eq!(delimiter_txt("Ana,monthly\rBen,yearly\r"), Some(b','));
        // A quote inside a cell doesn't hide the commas after it.
        assert_eq!(
            delimiter_txt("Dr. \"Ana Torres,Monthly\nBen Okoro,Yearly\nCleo Park,Monthly\n"),
            Some(b',')
        );
        // On exactly half the rows, with no headings: part of the names.
        assert_eq!(
            delimiter_txt("Ana Torres, monthly\nBen Okoro, yearly\nCleo Park\nDan Lee\n"),
            None
        );
        // Two quotes in a quoted cell are a quote: the comma after them is still in the cell.
        assert_eq!(
            delimiter_txt("Name;Note\nAna;\"He said \"\"hi\"\", ok\"\nBen;\"a, b\"\n"),
            Some(b';')
        );
        // In a tab file, a comma and a stray quote in a note don't join the rows after it.
        assert_eq!(
            delimiter_txt("Ana\tsaid ,\"hi\nBen\tx, y\nCleo\tz\nDan\tw\n"),
            Some(b'\t')
        );
        assert_eq!(delimiter_txt(""), None);
        assert_eq!(delimiter_txt("\n \r\n"), None);
        // A `.csv` has columns: one comma is enough, whatever the headings.
        assert_eq!(
            delimiter(
                "Nombre,Frecuencia\nAna,mensual\nBen\nCleo\n",
                b"\t;,|",
                true
            ),
            Some(b',')
        );
        assert_eq!(delimiter("Ana Torres\nCleo Park\n", b"\t;,|", true), None);
        // A `.tsv` trusts only the tab.
        assert_eq!(
            delimiter("Ana Torres\nBen Okoro, Jr.\nCleo Park\n", b"\t", true),
            None
        );
        // In a `.tsv`, the tab, even when a comma comes up more steadily.
        assert_eq!(
            delimiter("Chen, Maya\tMonthly\tx\nMarsh, Theo\tYearly\n", b"\t", true),
            Some(b'\t')
        );
        // One name alone, with a comma: a name; with headings, a heading row.
        assert_eq!(delimiter_txt("Ben Okoro, Jr.\n"), None);
        assert_eq!(delimiter_txt("Name,How often\n"), Some(b','));
        // Every line has a comma and a tab: the tab.
        assert_eq!(
            delimiter_txt("Name\tNote\nChen, Maya\thi\nMarsh, Theo\tyo\n"),
            Some(b'\t')
        );
        // A tab is never part of a name: one row, or a tab on fewer than half the rows, is enough.
        assert_eq!(delimiter_txt("Ana Torres\tMonthly\n"), Some(b'\t'));
        assert_eq!(delimiter_txt("Ana\tMonthly\nBen\nCleo\n"), Some(b'\t'));
        // Nor is a semicolon or a bar.
        assert_eq!(
            delimiter_txt("Ana Torres;Monthly\nBen Okoro\nCleo Park\n"),
            Some(b';')
        );
        assert_eq!(delimiter_txt("Ana Torres|Monthly\n"), Some(b'|'));
        // A comma on every row still beats a semicolon in one note.
        assert_eq!(
            delimiter_txt("Name,Note\nAna,hi;there\nBen,yo\n"),
            Some(b',')
        );
        // A first row of only separators doesn't hide the headings under it.
        assert_eq!(
            delimiter_txt(",,\nName,How often\nAna,Yearly\nBen\nCleo\nDan\n"),
            Some(b',')
        );
        assert_eq!(
            delimiter_txt("\"\",\"\"\nName,How often\nAna,Yearly\nBen\nCleo\nDan\n"),
            Some(b',')
        );
        assert_eq!(rows(" , \nAna\n", b',', 20), vec!["Ana"]);
        // In a `.txt`, a comma on every row beats a tab on one (a note with a tab in it).
        assert_eq!(
            delimiter_txt("Name,Note\nAna,hi\tthere\nBen,yo\n"),
            Some(b',')
        );
        assert_eq!(
            delimiter_txt("Name,Note\nAna,\"hi\tthere\"\nBen,yo\n"),
            Some(b',')
        );
    }
}
