# Product

<!-- impeccable:product-schema 1 -->

<!-- Inferred from the issue, README and code; correct anything that is wrong. -->

## Platform

web

(A Tauri app: the UI is HTML/CSS/React rendered by Apple's WebKit inside native windows. It ships
on macOS and iPhone, so its design language is Apple's: macOS on the Mac, iOS on the phone, not
the web.)

## Users

One person on their own Mac who wants to keep up with friends, family and old colleagues, and
knows they drift apart when nothing prompts them. They glance at Friendship Reminder from the menu bar a few
times a week, act in seconds ("I texted Maya: Done"), and open Settings rarely: to add someone,
block a trip, or change which days count. On iPhone they open Friendship Reminder from the home screen
for the same glance, and get the reminder as a notification in the morning.

## Product Purpose

Friendship Reminder reminds you to reach out to people at the rhythm you pick (every month, three months, six
months, or year). It picks a day to aim for, avoids blocked dates, can keep to weekends or
weekdays, and if a day to aim for goes by without contact, aims for the next good days. Success:
the people you care about hear from you about as often as you meant, and the app takes almost no
attention.

## Positioning

A personal reminder that lives in the menu bar, keeps everything on the Mac with no tracking, and
is open source. Signing in with Apple to a Friendship Reminder account is optional; it keeps the list in sync
between the Mac and iPhone apps. It is not a contacts manager or a CRM: there are no notes,
fields, pipelines or scores, only a name, a rhythm, and the last time you were in touch.

## Operating Context

- The menu bar dropdown (360 x 520 pt, opens under the tray icon, closes when it loses focus or on
  Escape): who to reach out to now, with a Done button each, and the next few coming up.
- The first-run guide, on a new Mac or iPhone, in two pages with dots for where you are, and a
  last one when people were added: a welcome that says how the app works in three lines and offers Sign in with Apple (or Not now);
  picking people from Contacts, after saying what the app reads and writes (or Skip); and
  "You're set", listing the first reminders, where the iPhone offers to turn notifications on (iOS
  asks then; the Mac never asks). Each page shows once; "You're set" only when people were added.
  Someone already using the app never sees it. After Skip, the empty People and Today screens offer
  ways to add someone.
- A person added from Contacts has a link on their contact card; tapping it opens the app at
  them (Settings › People on the Mac, the People tab on iPhone), or says they're no longer in the list.
- The Settings window (called Preferences before macOS 13): People (add by name or from Contacts, edit, mark done,
  select and delete), Blocked dates (add, remove), General (which days count, notifications, open at login, and
  Account: sign in with Apple, sign out after a question, and how syncing is going). The dropdown's empty list
  and its "All 12 people…" lead there.
- macOS notifications on the reminder day; the menu bar shows the count of people due.
- The iPhone app: one screen with four tabs (Today, People, Blocked, Settings). Today is the
  dropdown's list; the other tabs are the Settings window's panes. Reminders are booked with iOS ahead
  of time for 9:00 on the reminder day, since iOS stops the app when it isn't on screen.
- Light and dark mode both, following the system.

## Capabilities and Constraints

- Data is one JSON file in the app's data folder; a damaged file is moved aside and reported.
- Dates are calendar days (no times). "Due" starts on the reminder day. "Missed" means the
  aimed-for day went by without Done, along with the rest of that weekend (under weekends only) or
  that week (under weekdays only); under Custom days (the days of the week picked), just that day.
  Done asks when you were in touch (the day suggested, today, or another day) and counts from it. A missed person stays due
  while the app aims for the next run of allowed days, past any blocked dates.
- macOS 13 or newer, iOS 16 or newer. WebKit only (Safari's engine), so CSS must work in Safari 16.
- Tests address the UI by accessible names, labels and a few `data-testid`s
  (`due-person`, `upcoming-person`, `person-row`, `blocked-row`, `account-email`, `sync-status`);
  copy changes must keep them.
- The web page loads no web fonts and makes no network requests: the content security policy
  allows only the app's own files. Signing in to a Friendship Reminder account (optional) and syncing with it
  are the only network use with your data: the sign-in page opens in the browser (Apple's own sign-in sheet on
iPhone), and the app's own requests
  (signing in, syncing) go from the Rust side. The Mac app also asks GitHub, once a day (unless
  turned off in Settings › General), for its latest version, sending nothing about the user; a new
  version installs only when signed with the app's own key, and only when the user says.

## Brand Commitments

- The name is **Friendship Reminder** (it was Friends until v0.1.2). Under the iPhone's
  home-screen icon it is **Friendship**, since iOS cuts longer names short. Plain, warm, short sentences ("Reach out now", "You're all caught up.").
- No guilt or gamification: no streaks, scores, or red alarm states for a missed day.
- Looks like it came with the Mac: System Settings' greys, groups and controls, with the Mac's own
  accent colour as the only colour. No custom brand palette. On iPhone: looks like it came with
  the iPhone, with iOS Settings' grouped greys and the system blue.

## Evidence on Hand

No real people may appear anywhere (the repo is public). Screenshots and tests use made-up names
(Maya Chen, Theo Marsh, Ada). There are no testimonials, user counts or press.

## Product Principles

1. Glanceable first: the dropdown answers "who now?" in one look.
2. Quiet: it's a nudge, not a nag. Missed is information, not failure.
3. Native: it should feel like it came with the Mac, and with the iPhone.
4. Local and private by default.

## Accessibility & Inclusion

Full keyboard use, visible focus, labels on every control, and contrast that holds in light and
dark mode. Respect reduced motion.
