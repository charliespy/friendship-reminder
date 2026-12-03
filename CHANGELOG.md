# Changelog

What changed in each version of Friendship Reminder (called Friends until v0.1.2), for the
people who use it. Each version's section is also its description on [GitHub Releases](https://github.com/charliespy/friendship-reminder/releases),
word for word, so it is short and in plain words, under **New**, **Fixed**, **Changed** and
**Good to know**. Versions follow [Semantic Versioning](https://semver.org/):
[CONTRIBUTING.md](CONTRIBUTING.md#releases) has the rule, and
[docs/RELEASING.md](docs/RELEASING.md) the steps.

## [Unreleased]

## [0.7.0] - 2026-12-02

### New

- Add people from a file: **Add from a file…** reads a spreadsheet (CSV, Excel or OpenDocument) or a
  plain list of names on your device, and you tick the people to add.
- Delete your account in Settings › Account › **Delete Account…**. Your account and your list are
  deleted for good, from every device. On iPhone, Apple asks you to confirm it's you.

### Fixed

- On iPhone, People's Select and + buttons line up with the right edge.
- The update button in Settings › General dims while it installs or looks for a new version.
- Switching accounts keeps Undo working when the list can't be saved.
- **Another day**'s calendar starts the day after you were last in touch.
- The Undo line shows the whole message and stays while you read it.

### Changed

- Your list now goes with your account: signing out uploads your latest changes and takes the list
  off this device, and it comes back when you sign in again.

## [0.6.0] - 2026-11-30

### New

- On the Mac, Friendship Reminder looks for a new version once a day and, when there is one, says
  so in the menu bar list and in Settings › General, with **Install and Restart**. You can turn the
  daily check off there, or click **Check Now**. It asks GitHub for the latest version and sends
  nothing about you.
- A new look on the Mac and iPhone, in the style of macOS 26 and iOS 26: rounder groups, pill-shaped
  buttons, and frosted glass for what floats over the list, like the iPhone's tab bar, which now
  floats above the page.

### Fixed

- On iPhone, Delete… in the edit form is red again, and Save is no longer hidden under the tab bar
  when you edit someone near the bottom of the list.

### Changed

- Editing someone opens their row where it is, keeping their name and when you're due to reach out
  at the top, instead of a separate blue panel.
- On iPhone, Account is now at the top of Settings, and Add person is a round + beside Select.
- Updated the libraries Friendship Reminder is built on.

### Good to know

- Copies from before this version can't update themselves: download this one once by hand. From
  then on, new versions install from inside the app.

## [0.5.0] - 2026-11-30

### New

- **Undo** after Done and after removing blocked dates: a line under the list says what happened,
  with an Undo button, for a few seconds.
- People has a **Select** button for deleting several people at once; the tick boxes only show
  then. Edit opens in place of the person, and has its own Delete.
- With more than 12 people, People has a search field.
- On the Mac, the menu bar list works with the arrow keys, ⌘, opens Settings and ⌘Q quits. It's
  only as tall as what it shows, and with nobody in it yet, offers **Add people…**.
- When Contacts access is off, the picker offers **Open Settings…** and **Add by name**.

### Fixed

- Done's question no longer shows a stray blue line, and "Another day" starts on the day you
  missed (or yesterday).
- A contact-card link to someone who isn't in your list on that device says so, instead of
  opening an empty window.
- The first-run guide's buttons stay in view when the window opens at its first size.

### Changed

- On the Mac, Preferences is now **Settings**, as in macOS 13 and later, and its Settings page is
  called **General**.
- A missed reminder says which day went by and the next one: "Missed Sat, Nov 14 · next Sat,
  Nov 21". Coming up reads "In 4 weeks · Mon, Dec 14". The Missed tag is orange, Due isn't.
- Plainer words: the permission is "notifications" everywhere, the day choices are one short line
  each, and errors say what to do next. A missed reminder now says "Still a good time to reach out
  to …".
- Signing out asks first, and says your list stays on this device.
- Errors show under the field they're about.
- On iPhone, text follows your text size in iOS Settings, small buttons are easier to tap, the
  Contacts picker keeps Cancel and Add on screen, the notifications card sits under who to reach
  out to (and stays away after a second Not now), and Blocked has its own icon.
- Updated the libraries Friendship Reminder is built on.

## [0.4.0] - 2026-11-29

### New

- A clearer welcome for new users: it says how Friendship Reminder works in three short lines before
  offering to sign in, and shows which step you're on.
- After you add people, a last step shows who your first reminders are for. On iPhone, it's where
  you can turn reminders on, and iOS asks about notifications then.

### Fixed

- The iPhone app's home-screen icon is now Friendship Reminder's own, as on the Mac, in place of a
  placeholder.
- Keyboard focus is no longer lost when the welcome moves on or closes, when Today's card closes,
  when the sign-in, Contacts or Account buttons change, or after Save or Discard in Days to aim for.
- Searching Contacts finds names with letters like ı, ł and ø when you type them plainly.
- The Due tag stays whole when a long name is cut short.
- The arrow keys move between the tabs.
- Blocked dates from another device that end after the year 2299 no longer trip up syncing.

### Changed

- Before Contacts asks for access, Friendship Reminder says plainly what it reads (names, and the
  web addresses on a card to spot people already in your list) and what it adds (a link on each
  person's card). The permission prompt and the contact picker say the same.
- With nobody in your list yet, People offers buttons to add someone from Contacts or by name, and
  Today points you there.

## [0.3.0] - 2026-11-26

### New

- **Import from Contacts**: Add person can now add one or several people from Contacts at once.
  Search, tick who you want, pick how often for each, and add them. Friendship Reminder reads only
  their names, and adds a link back to the app on their cards: tap it in Contacts to open
  Friendship Reminder at that person.
- A short welcome when you first open Friendship Reminder: sign in with Apple (or choose Not now),
  then pick people from Contacts (or Skip). Friendship Reminder says what it reads before it asks
  for your contacts.
- On iPhone, if you share only some contacts, the people you chose in Apple's screen go straight to
  "How often?", with no second list to tick. To share more, Share more contacts… takes you to
  Settings, and whoever you add there goes to "How often?" when you come back.

### Fixed

- After a few weeks without the app running, Done's "On the day suggested" offered a day weeks ago
  and left the person missed. It now offers the latest day that went by, and Done clears the
  reminder.
- On iPhone, reminders were never booked: clearing the old ones failed every time, so the booking
  stopped there. They're booked now.

### Changed

- On iPhone, Sign in with Apple uses Apple's own sign-in sheet (Face ID or your passcode), not a
  web page, so iOS no longer asks whether the app may use the account server's address.
- On iPhone, Friendship Reminder no longer asks to send notifications the moment it opens. Once
  you've added people, Today offers to turn reminders on, and iOS asks then.

## [0.2.0] - 2026-11-25

### New

- You can sign in with Apple in Preferences → Settings. While you're signed in, your people,
  blocked dates and day setting sync with your Friendship Reminder account. Signed out, everything
  stays on this Mac as before.
- **Custom day** replaces "Any day" in Settings: pick the days of the week you're free, and
  Friendship Reminder only aims for those. All seven start picked, which works the way "Any day"
  did. Changes to these days now wait for **Save** (or Discard), since saving reschedules everyone.
- **Done** now asks when you were in touch: on the suggested day, today, or another day from a
  calendar. The next reminder counts from that day.
- An iPhone version is on the way: sign in with Apple on both to keep them in sync.

### Changed

- Friends is now called **Friendship Reminder**. Your list, your sign-in and "Open at login" carry
  over. It installs next to the old Friends app: quit Friends, open Friendship Reminder from
  Applications once, then move Friends to the Bin.
- Friendship Reminder now also has a Dock icon. Click it to open Preferences; the menu bar icon
  works as before.
- A calmer look that matches the Mac's own apps, like System Settings: neutral greys and one
  colour, your Mac's accent colour. Missed days are still orange.

### Good to know

- After you update, the older version of the app can't read a list that uses Custom day, so update
  every Mac you use.

## [0.1.2] - 2026-11-21

### Changed

- The download itself is now also checked by Apple, so macOS opens the disk image without a
  warning too.

## [0.1.1] - 2026-11-21

### Fixed

- After you delete people, click Deselect all, or click Done or Remove in Preferences, the keyboard
  stays where you were instead of jumping back to the top of the window.

### Changed

- Friends is now signed with an Apple Developer ID and checked by Apple, so macOS opens it
  without the "unidentified developer" warning.

## [0.1.0] - 2026-11-19

### New

- A new look: calm, native macOS styling in light and dark mode.
- If Friends can't read its data folder when it starts, it tells you in an alert instead of
  quitting without a word.

### Changed

- Friends is now a new app. It keeps its own list of people and sends its own notifications,
  instead of writing to Apple Reminders.
- Removed the "Add Reminders for Today" and "Delete All Reminders" buttons. They only worked with
  Apple Reminders, which Friends no longer uses.

### Good to know

- Friends isn't signed with an Apple Developer ID yet, so macOS blocks the first launch. Open it once and click **Done**, then go to **System Settings → Privacy & Security** and click **Open Anyway** (the README has the details). On macOS 13 or 14, Control-click the app
  and choose **Open** instead.
- If you used the old version, your people, blocked dates and settings don't carry over: add your
  friends again. You can delete the old "Friends" list in Reminders.
