//! Adding people from a file: what the app finds in CSV, text and Excel files, adding them, and
//! Undo.

use std::fs;
use std::path::PathBuf;

use base64::Engine;
use chrono::NaiveDate;
use friends_core::api::{App, ErrorKind};
use friends_core::import::{read, FileRead, Names, Options};
use friends_core::model::{Data, NewPerson};
use friends_core::store::Store;
use serde_json::json;

fn date(y: i32, m: u32, d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, d).unwrap()
}

fn today() -> NaiveDate {
    date(2026, 8, 19)
}

fn open(name: &str) -> App {
    let dir =
        std::env::temp_dir().join(format!("friends-import-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let path: PathBuf = dir.join("friends.json");
    App::open(Store::new(&path)).unwrap()
}

fn read_text(name: &str, text: &str) -> FileRead {
    read(
        name,
        text.as_bytes(),
        &Data::default(),
        today(),
        Options::default(),
    )
    .unwrap()
}

fn error(name: &str, bytes: &[u8]) -> String {
    read(name, bytes, &Data::default(), today(), Options::default())
        .unwrap_err()
        .0
}

fn names(file: &FileRead) -> Vec<&str> {
    file.people.iter().map(|p| p.name.as_str()).collect()
}

#[test]
fn a_plain_list_one_name_per_line() {
    let file = read_text("friends.txt", "Maya Chen\n\n  Theo   Marsh \nPriya Shah\n");
    assert_eq!(names(&file), ["Maya Chen", "Theo Marsh", "Priya Shah"]);
    assert!(file.people.iter().all(|p| p.frequency_days == 30));
    assert!(file.people.iter().all(|p| p.last_connected.is_none()));
    assert!(file.name_choices.is_empty());
    assert_eq!(file.frequency_column, None);
}

#[test]
fn a_tab_separated_text_file_has_columns() {
    // Excel's "Text (Tab delimited)" saves a `.txt`; a tab is never part of a name.
    let file = read_text("friends.txt", "Ana Torres\tMonthly\n");
    assert_eq!(names(&file), ["Ana Torres"]);
    let file = read_text("friends.txt", "Ana\tYearly\nBen\nCleo\n");
    assert_eq!(names(&file), ["Ana", "Ben", "Cleo"]);
    assert_eq!(file.people[0].frequency_days, 365);
    let file = read_text("friends", "Ana\tYearly\nBen\nCleo\n");
    assert_eq!(names(&file), ["Ana", "Ben", "Cleo"]);
    // A comma on every row still beats a tab in one note.
    let file = read_text(
        "friends.txt",
        "Name,How often\nAna,Yearly\tok\nBen,Monthly\n",
    );
    assert_eq!(names(&file), ["Ana", "Ben"]);
    assert_eq!(file.frequency_column.as_deref(), Some("How often"));
}

#[test]
fn a_semicolon_or_a_bar_in_a_text_file_makes_columns() {
    // Unlike a comma, a name almost never holds either, so one row is enough.
    let file = read_text("friends.txt", "Ana Torres;Monthly\nBen Okoro\nCleo Park\n");
    assert_eq!(names(&file), ["Ana Torres", "Ben Okoro", "Cleo Park"]);
    assert_eq!(file.people[0].frequency_days, 30);
    let file = read_text("friends.txt", "Ana Torres|Monthly\n");
    assert_eq!(names(&file), ["Ana Torres"]);
    let file = read_text("friends", "Ana;Yearly\nBen\nCleo\n");
    assert_eq!(names(&file), ["Ana", "Ben", "Cleo"]);
    assert_eq!(file.people[0].frequency_days, 365);
}

#[test]
fn an_empty_top_row_doesnt_hide_the_headings() {
    let file = read_text(
        "friends.txt",
        ",,\nName,How often\nAna,Yearly\nBen\nCleo\nDan\n",
    );
    assert_eq!(names(&file), ["Ana", "Ben", "Cleo", "Dan"]);
    assert_eq!(file.frequency_column.as_deref(), Some("How often"));
    assert_eq!(file.people[0].frequency_days, 365);
    // Rows of nothing but separators: an empty file.
    assert_eq!(error("friends.csv", b",,\n,,\n"), "That file is empty.");
    assert_eq!(error("friends.txt", b",,\n\t\n"), "That file is empty.");
}

#[test]
fn a_comma_in_one_name_doesnt_make_a_list_of_names_a_spreadsheet() {
    let file = read_text("names.txt", "Ana Torres\nBen Okoro, Jr.\nCleo Park\n");
    assert_eq!(names(&file), ["Ana Torres", "Ben Okoro, Jr.", "Cleo Park"]);
    assert!(file.name_choices.is_empty());
    assert_eq!(file.frequency_column, None);
    // A separator in headings the app knows, or on more than half the rows, still separates
    // columns: a CSV where only some rows have a second column, and a TSV whose names hold commas.
    let file = read_text(
        "friends.csv",
        "Name,How often\nAna Torres,Yearly\nBen Okoro\nCleo Park\n",
    );
    assert_eq!(names(&file), ["Ana Torres", "Ben Okoro", "Cleo Park"]);
    assert_eq!(file.frequency_column.as_deref(), Some("How often"));
    assert_eq!(file.people[0].frequency_days, 365);
    let file = read_text(
        "friends.tsv",
        "Name\tHow often\nOkoro, Ben\tYearly\nCleo Park\tMonthly\n",
    );
    assert_eq!(names(&file), ["Okoro, Ben", "Cleo Park"]);
    assert_eq!(file.people[0].frequency_days, 365);
    // Headings the app knows say it's a spreadsheet, even when no other row has a comma.
    let file = read_text(
        "friends.csv",
        "Name,Email\nAna Torres\nBen Okoro\nCleo Park\n",
    );
    assert_eq!(names(&file), ["Ana Torres", "Ben Okoro", "Cleo Park"]);
    // An address over two lines, in quotes, is one row.
    let file = read_text(
        "friends.csv",
        "Name,Address,How often\n\
         Ana Torres,\"1 Main St\nSpringfield\",Yearly\n\
         Ben Okoro,\"2 Oak Ave\nRiverside\",Monthly\n",
    );
    assert_eq!(names(&file), ["Ana Torres", "Ben Okoro"]);
    assert_eq!(file.people[0].frequency_days, 365);
}

#[test]
fn a_csv_with_headings() {
    let file = read_text(
        "friends.csv",
        "Name,How often,Last contacted,Phone\n\
         Maya Chen,weekly,2026-07-01,555-0100\n\
         Theo Marsh,Quarterly,,555-0101\n\
         Priya Shah,twice a year,someday,\n\
         Jo Park,,2027-01-01,\n",
    );
    assert_eq!(
        names(&file),
        ["Maya Chen", "Theo Marsh", "Priya Shah", "Jo Park"]
    );
    let days: Vec<u32> = file.people.iter().map(|p| p.frequency_days).collect();
    assert_eq!(days, [30, 90, 180, 30]);
    let last: Vec<_> = file.people.iter().map(|p| p.last_connected).collect();
    // No date, a date the app can't read, and one in the future: in touch today, when added.
    assert_eq!(last, [Some(date(2026, 7, 1)), None, None, None]);
    assert_eq!(file.frequency_column.as_deref(), Some("How often"));
    assert_eq!(file.last_column.as_deref(), Some("Last contacted"));
    // Only names can be names: the other columns hold how often, dates and numbers.
    assert!(file.name_choices.is_empty());
    assert_eq!(
        file.names,
        Names {
            column: 0,
            last: None
        }
    );
}

#[test]
fn first_and_last_names_are_joined() {
    // As Google Contacts and Outlook export them.
    let file = read_text(
        "contacts.csv",
        "First Name,Middle Name,Last Name,E-mail 1 - Value\n\
         Maya,,Chen,maya@example.com\n\
         Theo,,,theo@example.com\n",
    );
    assert_eq!(names(&file), ["Maya Chen", "Theo"]);
    assert_eq!(
        file.names,
        Names {
            column: 0,
            last: Some(2)
        }
    );
    let labels: Vec<&str> = file.name_choices.iter().map(|c| c.label.as_str()).collect();
    assert_eq!(
        labels,
        [
            "First Name + Last Name",
            "First Name",
            "Last Name",
            "E-mail 1 - Value"
        ]
    );
}

#[test]
fn the_user_can_pick_the_names_column() {
    let text = "Nickname,Full name\nMay,Maya Chen\nT,Theo Marsh\n";
    let file = read_text("friends.csv", text);
    assert_eq!(names(&file), ["Maya Chen", "Theo Marsh"]);
    let options = Options {
        names: Some(Names {
            column: 0,
            last: None,
        }),
        ..Options::default()
    };
    let file = read(
        "friends.csv",
        text.as_bytes(),
        &Data::default(),
        today(),
        options,
    )
    .unwrap();
    assert_eq!(names(&file), ["May", "T"]);
    // A column that isn't in the file: the app's own guess.
    let options = Options {
        names: Some(Names {
            column: 7,
            last: None,
        }),
        ..Options::default()
    };
    let file = read(
        "friends.csv",
        text.as_bytes(),
        &Data::default(),
        today(),
        options,
    )
    .unwrap();
    assert_eq!(names(&file), ["Maya Chen", "Theo Marsh"]);
}

#[test]
fn without_headings_the_first_column_of_words() {
    let file = read_text("friends.csv", "1,Maya Chen,monthly\n2,Theo Marsh,yearly\n");
    assert_eq!(names(&file), ["Maya Chen", "Theo Marsh"]);
    assert_eq!(file.frequency_column.as_deref(), Some("Column C"));
    assert_eq!(file.people[1].frequency_days, 365);
}

#[test]
fn last_name_first_can_be_joined_the_right_way_round() {
    let text = "Chen, Maya\nMarsh, Theo\n";
    let file = read_text("friends.txt", text);
    assert_eq!(names(&file), ["Chen", "Marsh"]);
    let join = file
        .name_choices
        .iter()
        .find(|c| c.label == "Column B + Column A")
        .expect("offers first name then last");
    let options = Options {
        names: Some(join.names),
        ..Options::default()
    };
    let file = read(
        "friends.txt",
        text.as_bytes(),
        &Data::default(),
        today(),
        options,
    )
    .unwrap();
    assert_eq!(names(&file), ["Maya Chen", "Theo Marsh"]);
}

#[test]
fn semicolons_tabs_and_quotes() {
    // As Excel saves CSV where a comma is the decimal point.
    let file = read_text(
        "friends.csv",
        "Name;How often\n\"Chen, Maya\";Monthly\nTheo Marsh;Yearly\n",
    );
    assert_eq!(names(&file), ["Chen, Maya", "Theo Marsh"]);
    let file = read_text("friends.tsv", "Name\tHow often\nMaya Chen\tYearly\n");
    assert_eq!(file.people[0].frequency_days, 365);
}

#[test]
fn repeats_and_people_already_in_the_list() {
    let mut data = Data::default();
    data.add_person("Theo Marsh", 30, today(), today()).unwrap();
    let text = "Name\nMaya Chen\nmaya  chen\ntheo marsh\n---\n123\n";
    let file = read(
        "friends.csv",
        text.as_bytes(),
        &data,
        today(),
        Options::default(),
    )
    .unwrap();
    assert_eq!(names(&file), ["Maya Chen", "theo marsh"]);
    assert_eq!(file.repeated, 1);
    assert!(!file.people[0].added);
    assert!(file.people[1].added);
}

#[test]
fn long_names_are_cut_to_fit() {
    let long = "A".repeat(150);
    let file = read_text("friends.txt", &long);
    assert_eq!(file.people[0].name.chars().count(), 100);
}

#[test]
fn dates_day_or_month_first() {
    // A 25 where the month would be: day first, whatever the user's own order.
    let file = read_text(
        "friends.csv",
        "Name,Last seen\nMaya Chen,03/04/2026\nTheo Marsh,25/04/2026\n",
    );
    let last: Vec<_> = file.people.iter().map(|p| p.last_connected).collect();
    assert_eq!(last, [Some(date(2026, 4, 3)), Some(date(2026, 4, 25))]);
    // Nothing to tell: the user's own order.
    let text = "Name,Last seen\nMaya Chen,03/04/2026\n";
    let us = read(
        "f.csv",
        text.as_bytes(),
        &Data::default(),
        today(),
        Options::default(),
    )
    .unwrap();
    assert_eq!(us.people[0].last_connected, Some(date(2026, 3, 4)));
    let options = Options {
        day_first: true,
        ..Options::default()
    };
    let uk = read("f.csv", text.as_bytes(), &Data::default(), today(), options).unwrap();
    assert_eq!(uk.people[0].last_connected, Some(date(2026, 4, 3)));
}

#[test]
fn text_in_other_encodings() {
    // Windows' Western encoding, as Excel on Windows saves CSV: "José" with é as 0xE9.
    let file = read(
        "friends.csv",
        b"Name\nJos\xe9 Ruiz\n",
        &Data::default(),
        today(),
        Options::default(),
    )
    .unwrap();
    assert_eq!(names(&file), ["José Ruiz"]);
    // UTF-8 with a byte order mark, as Excel's "CSV UTF-8" saves.
    let file = read_text("friends.csv", "\u{feff}Name\nZoë Adler\n");
    assert_eq!(names(&file), ["Zoë Adler"]);
    assert_eq!(file.names.column, 0);
    // UTF-16, as Excel's "Unicode Text" saves.
    let mut utf16 = vec![0xFF, 0xFE];
    for unit in "Name\tHow often\nZoë Adler\tYearly\n".encode_utf16() {
        utf16.extend(unit.to_le_bytes());
    }
    let file = read(
        "friends.txt",
        &utf16,
        &Data::default(),
        today(),
        Options::default(),
    )
    .unwrap();
    assert_eq!(names(&file), ["Zoë Adler"]);
    assert_eq!(file.people[0].frequency_days, 365);
}

#[test]
fn an_excel_file() {
    let mut book = rust_xlsxwriter::Workbook::new();
    // An empty first sheet: the people are on the next one.
    book.add_worksheet();
    let sheet = book.add_worksheet();
    let date_format = rust_xlsxwriter::Format::new().set_num_format("yyyy-mm-dd");
    for (col, heading) in ["Name", "Frequency (days)", "Last contact"]
        .iter()
        .enumerate()
    {
        sheet
            .write_string(0, u16::try_from(col).unwrap(), *heading)
            .unwrap();
    }
    sheet.write_string(1, 0, "Maya Chen").unwrap();
    sheet.write_number(1, 1, 90.0).unwrap();
    let on = rust_xlsxwriter::ExcelDateTime::from_ymd(2026, 7, 1).unwrap();
    sheet
        .write_datetime_with_format(1, 2, &on, &date_format)
        .unwrap();
    sheet.write_string(2, 0, "Theo Marsh").unwrap();
    sheet.write_string(2, 1, "yearly").unwrap();
    let bytes = book.save_to_buffer().unwrap();

    let file = read(
        "friends.xlsx",
        &bytes,
        &Data::default(),
        today(),
        Options::default(),
    )
    .unwrap();
    assert_eq!(names(&file), ["Maya Chen", "Theo Marsh"]);
    assert_eq!(file.people[0].frequency_days, 90);
    assert_eq!(file.people[0].last_connected, Some(date(2026, 7, 1)));
    assert_eq!(file.people[1].frequency_days, 365);
    assert_eq!(file.people[1].last_connected, None);
    // Saved without its ending: still a spreadsheet.
    let file = read(
        "friends",
        &bytes,
        &Data::default(),
        today(),
        Options::default(),
    )
    .unwrap();
    assert_eq!(names(&file), ["Maya Chen", "Theo Marsh"]);
}

#[test]
fn files_that_cant_be_used() {
    assert_eq!(error("friends.csv", b""), "That file is empty.");
    assert_eq!(error("friends.csv", b" \n\n"), "That file is empty.");
    assert_eq!(
        error("friends.csv", b"Name\n"),
        "There's nobody in that file, only headings."
    );
    assert_eq!(
        error("friends.csv", b"1,2\n3,4\n"),
        "Couldn't find any names in that file."
    );
    assert!(error("friends.numbers", b"PK..").starts_with("Numbers files can't be read."));
    assert!(error("friend.vcf", b"BEGIN:VCARD").starts_with("That's a contact card."));
    assert!(
        error("friends.xlsx", b"not a spreadsheet").starts_with("Couldn't read that spreadsheet.")
    );
    assert_eq!(
        error("photo.png", b"\x89PNG\r\n\x1a\n\0\0"),
        "Pick a CSV or Excel file."
    );
    let big = vec![b'a'; 5 * 1024 * 1024 + 1];
    assert_eq!(
        error("friends.csv", &big),
        "That file is over 5 MB. Pick a smaller one."
    );
    let many: String = (0..1001).map(|i| format!("Person {i}\n")).collect();
    assert!(
        error("friends.txt", many.as_bytes()).starts_with("That file has more than 1000 people.")
    );
    // Up to the limit is fine.
    let enough: String = (0..1000).map(|i| format!("Person {i}\n")).collect();
    assert_eq!(read_text("friends.txt", &enough).people.len(), 1000);
}

#[test]
fn read_file_through_the_app() {
    let app = open("read");
    let data =
        base64::engine::general_purpose::STANDARD.encode("Name,Last seen\nMaya Chen,03/04/2026\n");
    let args = json!({ "fileName": "friends.csv", "data": data, "dayFirst": true });
    let file = app.read_file(args, today()).unwrap();
    assert_eq!(file.people[0].last_connected, Some(date(2026, 4, 3)));
    let args = json!({ "fileName": "friends.csv", "data": data, "names": { "column": 1 } });
    // Dates aren't names.
    let err = app.read_file(args, today()).unwrap_err();
    assert_eq!(err.message, "Couldn't find any names in that file.");
    let bad = app
        .read_file(json!({ "fileName": "friends.csv", "data": "" }), today())
        .unwrap_err();
    assert_eq!(bad.kind, ErrorKind::Invalid);
    assert_eq!(bad.message, "That file is empty.");
    let wrong = app
        .read_file(json!({ "fileName": "friends.csv", "data": "%%%" }), today())
        .unwrap_err();
    assert_eq!(wrong.kind, ErrorKind::BadCall);
}

#[test]
fn adding_from_a_file_with_own_dates_and_undo() {
    let mut app = open("add");
    app.call(
        "add_person",
        json!({ "name": "Theo Marsh", "frequencyDays": 30, "lastConnected": today() }),
        today(),
    )
    .unwrap();
    let people = vec![
        NewPerson {
            name: "Maya Chen".into(),
            contact: None,
            frequency_days: 90,
            last_connected: Some(date(2026, 7, 1)),
        },
        NewPerson {
            name: "Priya Shah".into(),
            contact: None,
            frequency_days: 30,
            last_connected: None,
        },
    ];
    let answer = app
        .call(
            "add_people",
            json!({ "people": people, "lastConnected": today() }),
            today(),
        )
        .unwrap();
    let find = |name: &str| {
        answer
            .view
            .people
            .iter()
            .find(|p| p.person.name == name)
            .unwrap()
            .person
            .clone()
    };
    assert_eq!(find("Maya Chen").last_connected, date(2026, 7, 1));
    assert_eq!(find("Maya Chen").frequency_days, 90);
    assert_eq!(find("Priya Shah").last_connected, today());
    let token = answer.undo_token.expect("adding people can be undone");

    // Changed since (a Done): Undo would lose that, so it's refused.
    let mut again = open("add-changed");
    let added = again
        .call(
            "add_people",
            json!({ "people": [{ "name": "Ana Torres", "frequencyDays": 30 }], "lastConnected": date(2026, 8, 1) }),
            today(),
        )
        .unwrap();
    let id = added.view.people[0].person.id;
    again
        .call("mark_done", json!({ "id": id }), today())
        .unwrap();
    let refused = again
        .call(
            "undo",
            json!({ "token": added.undo_token.unwrap() }),
            today(),
        )
        .unwrap_err();
    assert_eq!(
        refused.message,
        "Ana Torres changed since, so this can't be undone. Delete them instead."
    );
    assert_eq!(again.view(today()).people.len(), 1);

    // Undo takes back those two, and only them.
    let undone = app
        .call("undo", json!({ "token": token }), today())
        .unwrap();
    let left: Vec<&str> = undone
        .view
        .people
        .iter()
        .map(|p| p.person.name.as_str())
        .collect();
    assert_eq!(left, ["Theo Marsh"]);
}

#[test]
fn a_date_in_the_future_is_refused() {
    let mut app = open("future");
    let people =
        json!([{ "name": "Maya Chen", "frequencyDays": 30, "lastConnected": "2027-01-01" }]);
    let err = app
        .call(
            "add_people",
            json!({ "people": people, "lastConnected": today() }),
            today(),
        )
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::Invalid);
    assert!(app.view(today()).people.is_empty());
}
