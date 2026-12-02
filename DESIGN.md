---
name: Friendship Reminder
description: A macOS menu bar reminder, and its iPhone app, that look like they came with the Mac and the iPhone.
colors:
  window: "#ececec"
  sidebar: "#e3e3e3"
  group: "#ffffff"
  control: "#ffffff"
  control-down: "#e3e3e3"
  hover: "rgb(0 0 0 / 5%)"
  label: "#1d1d1f"
  label-2: "#636366"
  label-3: "#6e6e73"
  separator: "rgb(0 0 0 / 10%)"
  separator-strong: "rgb(0 0 0 / 18%)"
  accent: "#007aff"
  on-accent: "#ffffff"
  accent-tint: "rgb(0 122 255 / 12%)"
  focus: "rgb(0 122 255 / 60%)"
  selection: "rgb(0 122 255 / 22%)"
  orange: "#b25000"
  orange-tint: "rgb(255 149 0 / 16%)"
  danger: "#d70015"
  danger-fill: "#e0352b"
  monogram-top: "#8e8e93"
  monogram-bottom: "#6f6f74"
  glass: "rgb(255 255 255 / 72%)"
  glass-thick: "rgb(252 252 254 / 82%)"
  open-row: "rgb(0 0 0 / 2.5%)"
typography:
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Helvetica Neue, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.38
    letterSpacing: "-0.015em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Helvetica Neue, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.38
  wordmark:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Helvetica Neue, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.38
    letterSpacing: "-0.005em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Helvetica Neue, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.38
    fontFeature: "tnum"
  body-strong:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Helvetica Neue, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.38
  button:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Helvetica Neue, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.38
  meta:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Helvetica Neue, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.38
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, Helvetica Neue, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.38
    letterSpacing: "0.01em"
rounded:
  md: "8px"
  xl: "14px"
  sheet: "18px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "26px"
  button-push:
    backgroundColor: "{colors.control}"
    textColor: "{colors.label}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "26px"
  button-push-active:
    backgroundColor: "{colors.control-down}"
  button-done:
    backgroundColor: "{colors.control}"
    textColor: "{colors.label}"
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "22px"
  button-done-active:
    backgroundColor: "{colors.control-down}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.label-2}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "26px"
  button-quiet-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.label}"
  button-quiet-active:
    backgroundColor: "{colors.control-down}"
  button-danger:
    backgroundColor: "{colors.danger-fill}"
    textColor: "#ffffff"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "26px"
  button-sm:
    padding: "0 8px"
    height: "22px"
  group:
    backgroundColor: "{colors.group}"
    rounded: "{rounded.xl}"
  input:
    backgroundColor: "{colors.group}"
    textColor: "{colors.label}"
    rounded: "{rounded.md}"
    padding: "0 8px"
    height: "26px"
  tag-count:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
    height: "17px"
  tag-missed:
    backgroundColor: "{colors.orange-tint}"
    textColor: "{colors.orange}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
    height: "17px"
  tag-due:
    backgroundColor: "{colors.accent-tint}"
    textColor: "{colors.label}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
    height: "17px"
  sidebar-row:
    backgroundColor: "transparent"
    textColor: "{colors.label}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0 8px"
    height: "28px"
  sidebar-row-selected:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
  person-row:
    padding: "8px 12px"
    height: "48px"
  avatar:
    textColor: "#ffffff"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    size: "28px"
  selection-bar:
    backgroundColor: "{colors.glass-thick}"
    rounded: "{rounded.xl}"
    padding: "8px 12px"
  banner:
    backgroundColor: "{colors.orange-tint}"
    textColor: "{colors.label}"
    typography: "{typography.meta}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  caught-up:
    backgroundColor: "{colors.group}"
    textColor: "{colors.label-2}"
    rounded: "{rounded.xl}"
    padding: "12px"
---

# Design System: Friendship Reminder

## Overview

**Creative North Star: "Came With The Mac"**

Friendship Reminder looks like an app Apple shipped, in Apple's current look: Liquid Glass, from macOS 26 and iOS 26. It borrows System Settings: the plain window grey, solid rounded groups, the system's label greys, and capsule buttons. What floats over the content is glass: the iPhone's tab bar, sheets, and the Undo and selection bars; the Mac's Settings sidebar is an inset pane in the sidebar grey with glass's rim. Nothing is branded. A user should not be able to tell where macOS ends and Friendship Reminder begins.

There is one colour: the Mac's own accent, the one the user picked in System Settings > Appearance. It is blue unless they chose another. It marks the main action and what is selected. Orange marks a missed day. Red is kept for deleting and errors. Everything else is grey.

The app is small and dense, at Mac control sizes. Type is the system face, 11 to 20px, with tabular figures. One 48px row and one 28px disc are shared by the dropdown and Settings. Light and dark mode follow the Mac, with the same roles in both.

**Key Characteristics:**
- Plain window grey, solid rounded groups lifted just off it, label greys; dark mode keeps the same roles.
- Glass (translucent, blurred, a bright rim, a soft drop) only for what floats: tab bar, sheets, bars.
- Capsule buttons and pop-ups.
- The Mac's accent is the only colour; orange for missed, red for delete and errors.
- Push buttons darken when pressed, like the Mac's.
- Contacts-style grey monogram discs, the same for everyone.
- System type only, 11 to 20px, tabular figures.

## Colors

Neutral system greys, with the user's own accent as the one colour.

### Primary
- **Mac Accent** (`-apple-system-control-accent`, fallback system blue): primary buttons, the selected sidebar row, the count tag, checkbox and radio fills, the caret, the focus ring and text selection. In WebKit it follows the Mac's accent setting, light and dark. Elsewhere it falls back to system blue (#007aff, dark #0a84ff).
- **Accent Tint, Focus, Selection** (accent at 12%, 60% and 22%; the ring is 55% in dark mode): the selection bar's fill, the 3px focus ring, and selected text. When `color-mix` is supported they are mixed from the live accent, so they follow the user's colour too.
- **On Accent** (white): text on accent fills. On the selected sidebar row the count tag flips to white with accent text.

### Secondary
- **Missed Orange** (light #b25000 / dark #ffa337): the missed day in an overdue person's meta line (only the "Missed …" words, everywhere: the rest of the line stays Label 2), and the text of the Missed tag. Its tint (orange at 16-18%) fills the Missed tag and the alert banner.

### Tertiary
- **Delete Red** (text light #d70015 / dark #ff6961; fill light #e0352b / dark #d93a30): the delete button fill and error messages. Nothing else.

### Neutral
- **Window Grey** (dark #1e1e1e): the ground of the dropdown and the Settings pane.
- **Sidebar Grey** (dark #282828): the Settings source list.
- **Group White** (dark #2a2a2a): inset groups, inputs and the caught-up note.
- **Control White / Control Down** (dark #4a4a4c / #5c5c5f): push buttons at rest and pressed.
- **Hover** (black 5% / white 7%): hover fill for quiet buttons.
- **Label, Label 2, Label 3** (dark #e8e8ea / #a1a1a6 / #98989d): primary text; secondary text (meta lines, section labels, hints, quiet buttons); placeholders.
- **Separator / Separator Strong** (black 10% / 18%; white in dark mode): hairlines between rows; the footer rule, sidebar edge, input stroke and scrollbar thumb.
- **Monogram Grey** (gradient #8e8e93 to #6f6f74; dark #78787d to #5a5a5e): the avatar disc.

### Named Rules
**The One Colour Rule.** The accent is the only colour. It means "act here" or "selected". Do not add a brand colour or a second action colour.

**The Missed Is Orange Rule.** A missed day is shown in orange, never red. It is information, not failure.

**The Red Means Delete Rule.** Red is only for deleting and for error messages.

**The Follow The Mac Rule.** Colour comes from the Mac. Use the accent token, never a fixed blue, so the user's own accent shows through.

## Typography

**Display Font:** none
**Body Font:** the system face (-apple-system, BlinkMacSystemFont, SF Pro Text, with Helvetica Neue)

**Character:** One face at Mac control sizes. Hierarchy comes from weight and grey, not from size jumps.

### Hierarchy
- **Headline** (700, 20px, -0.015em): Settings pane titles.
- **Title** (600, 15px): the bold first line of an empty state.
- **Wordmark** (700, 13px, -0.005em): "Friendship Reminder" in the dropdown header. In the sidebar it is 11px, 600, in Label 2.
- **Body** (400, 13px, 1.38): base text, sidebar rows and footer buttons. Pane intros stop at 60ch.
- **Body Strong** (600, 13px): person names, the selection count.
- **Button** (500, 13px): push buttons, choice titles, the selected sidebar row.
- **Meta** (400, 12px): meta lines, field labels (500), hints, errors, small buttons, the dropdown date.
- **Label** (600, 11px, 0.01em, sentence case): section labels above groups, and tags.

### Named Rules
**The Tabular Rule.** Figures are tabular everywhere (`font-variant-numeric: tabular-nums` on the root).

**The System Face Rule.** The system face is the only face. Load no web fonts.

## Layout

A 4px base: 4, 8, 12, 16, 24 and 32px. The dropdown fills its window edge to edge, so the native window's corners and shadow are the only frame. Its header is 12px 16px 8px, its body 4px 12px 12px, with 16px between sections, and a footer of quiet text buttons above a strong hairline. "Reach out now" sits in a white group. "Coming up" is a plain list on the window grey, at most five rows, then a quiet "All 12 people…". The window's height fits the list, from 220 to 520pt; past that the list scrolls. Row meta lines stay on one line (ellipsis, full text in the title).

Settings is a two-column grid: a 168px source-list sidebar and a pane padded 24px (32px at the bottom). Pane headers sit 24px above the content. Groups are 24px apart; setting groups are 32px apart. Form cards are padded 16px.

Every list row is at least 48px tall, padded 8px 12px, with a 12px gap and a 28px disc. Rows are split by 0.5px hairlines. Sidebar rows are 28px tall with 1px between them.

### Named Rules
**The One Row Rule.** Every list row in the dropdown and in Settings uses the same 48px row, 28px disc and 12px gap.

## Elevation & Depth

Two layers, as in Liquid Glass. The content (groups, rows, fields) sits on the window, lifted just off it by a hairline and a 1-3px shadow. Over it floats the glass: the iPhone's tab bar, the Mac's Done sheet, and the Undo and selection bars. The Mac's Settings sidebar is an inset pane with 14px corners in the Sidebar Grey, a step darker than the groups, edged with glass's rim; nothing moves behind it, so it isn't see-through. Glass is a near-white (light) or dark grey (dark) at 66-82% over a 22px blur with 180% saturation, a bright 0.5px rim on top, a fine line round it, and a soft drop (`--float`). Glass is never used on the content itself (groups, rows, fields); besides what floats, only the toolbar's capsules (iPhone People's Select and +) are glass, as in iOS 26. With Reduce Transparency, glass turns solid; where WebKit doesn't report that setting, glass is still at least two-thirds opaque, so text on it keeps its contrast. Without backdrop blur, it is the thicker glass. Blur is only where content moves behind: the iPhone's tab bar and status strip, the Undo and selection bars, the contact picker's bar, and the Mac's Done sheet; the iPhone's Done sheet is solid, over the dimmed list. The status bar's strip is tinted the window's own colour, so it only shows once content scrolls under it.

The window behind is the plain window grey: the accent stays for the main action and what is selected.

### Shadow Vocabulary
- **Lift** (`0 0 0 0.5px rgb(0 0 0 / 6%), 0 1px 3px rgb(0 0 0 / 5%)`; dark white 7% and black 30%): every group on the Mac. The iPhone's groups have none, as iOS's don't.
- **Glass Rim + Float** (`--glass-rim`, `--float`): everything made of glass.
- **Raise** (`box-shadow: 0 0 0 0.5px rgb(0 0 0 / 12%), 0 0.5px 1px rgb(0 0 0 / 14%)`; dark `0 0 0 0.5px rgb(255 255 255 / 8%), 0 0.5px 1px rgb(0 0 0 / 40%)`): push buttons only.
- **Focus** (`outline: 3px solid` focus, offset 1px; inputs use a 1px accent ring inside plus a 3px focus ring outside): every focusable control.

### Named Rules
**The Darken On Press Rule.** Pressed buttons darken, as the Mac's do. Grey buttons switch to Control Down. Accent and red buttons use `filter: brightness(0.86)`. They do not sink, move, scale or glow.

**The Glass Floats Rule.** Glass is only for what floats over the content. Groups, rows and fields stay solid, so text on them keeps full contrast.

## Shapes

Liquid Glass's rounder shapes. Buttons, pop-ups and tags are capsules (999px). On the Mac: 8px for fields and sidebar rows, 14px for groups, the sidebar, the selection and Undo bars and the update line (the last two may wrap), 18px for Done's sheet. On iPhone: 12px for fields, 26px for groups and sheets, and the tab bar a capsule. Discs are round. Lines are 0.5px hairlines. Groups have no borders.

## Components

### Buttons
Standard macOS push buttons.
- **Shape:** capsules, 26px tall, 12px sides; small buttons are 22px tall, 8px sides, 12px text.
- **Primary:** accent fill, white text, with Raise and a faint white rim on top. Pressed: brightness 0.86.
- **Push (outline):** Control White, Label text, with Raise. Pressed: Control Down.
- **Done:** a plain small push button. No colour of its own; it is the list's only action.
- **Quiet:** no fill, Label 2 text. Hover: Hover fill and Label text. Pressed: Control Down. Used in the footer (Label, 400) and for cancel and edit.
- **Danger:** red fill, white text, with Raise. Pressed: brightness 0.86. Only for deleting.
- **Save** (Days to aim for): the day setting reschedules everyone, so it's a draft until Save. Under the group: a Label 2 status on the left ("Not saved yet." / "Saved."), a quiet Discard while there are changes, and a primary Save, off until something changed. On iPhone the buttons share the row and the status sits above them.
- **Day buttons** (Custom days): seven 26px circles, M to S, Control White with Raise; a picked day fills with the accent and white text.

### Done's question
Done first asks "When were you in touch with …?" in a sheet over the window: the Window grey box (10px corners, a soft drop shadow, a dim backdrop), the answers as a grouped list (title, then the date in Label 2), and a quiet Cancel. The answers are the day suggested (once it has come), Today, and Another day…, which opens a date field (on the day suggested, else yesterday) and a primary Done. The focus ring is drawn inside an answer, following the group's corners.

### Undo
After a Done or removing blocked dates, a status line under the list for 8 seconds ("Marked Maya Chen as done · Undo", "Removed Winter trip · Undo"): a glass strip with the groups' corners and a soft drop shadow, 12px text, and an accent Undo button. It stays in view at the bottom while the list scrolls, and waits while the pointer or focus is on it. A long message (an Undo refused, with what to do instead) wraps onto more lines; it is never cut short.
- **Sign in with Apple:** black on light, white on dark, per Apple's rules.
- **Disabled:** 40% opacity. State changes are instant, as on the Mac: no fades.

### Tags
- **Count:** pill, 17px line, 11px 600, accent fill with white text. Flips to white with accent text on the selected sidebar row.
- **Missed:** the same pill in Orange Tint with orange text, beside an overdue person's name in People.
- **Due:** the same pill in Accent Tint with Label text, for someone due who hasn't missed a day.

### Cards / Containers
- **Corner Style:** 14px on the Mac, 26px on iPhone.
- **Background:** Group White on the window grey.
- **Shadow Strategy:** Lift on the Mac, none on iPhone (see Elevation & Depth).
- **Border:** none; rows inside are split by 0.5px separators.
- **Internal Padding:** rows 8px 12px; form cards 16px; choices 12px 16px.

### Inputs / Fields
- **Style:** Group White, 26px tall, 6px corners, a 0.5px inset Separator Strong stroke. Placeholders in Label 3. Field labels sit 4px above in 12px 500 Label 2.
- **Focus:** a 1px accent ring inside and a 3px focus ring outside.
- **Checkboxes and radios:** native and untinted, so the Mac draws them in its own accent.
- **Error:** 12px red text 4px below the field it is about (the core names the field), which gets a 1px red edge and points to it with `aria-describedby`.
- **Pop-up (How often):** a Mac pop-up button: Control fill with Raise, and a grey double chevron on the right.

### Navigation
The Settings source list (People, Blocked dates, General): a pane inset 8px inside the window, 168px wide with 14px corners, as in System Settings on macOS 26, in the Sidebar Grey with glass's rim. Rows are 30px with 8px corners, 13px Label, with no hover fill (like System Settings). Selected: accent fill, white text, 500; while another window is in front, a grey fill and Label text, as System Settings does.

### Person Row
A 48px row: grey disc, name in Body Strong with an ellipsis, a 12px meta line in Label 2 (its missed day orange), and a Done button. In People the meta line is the frequency, then when ("Monthly · missed Sat, Nov 14 · next Sat, Nov 21", "Quarterly · in 6 weeks · Mon, Dec 28"), on one line that ends in "…" when too long. Edit opens the person's row up where it is: its top stays the row (disc, name, and the frequency and when line; the name is its heading, and the form is named "Edit Theo Marsh" for a screen reader), the fields under it, on a faint shade (Open Row), never a colour. Delete… asks first.

### Avatar
A Contacts-style monogram: a 28px round disc in the Monogram gradient, the person's initial in white, 13px 500. The same grey for everyone.

### Selection Bar
People's Select (in the header, beside Add person) turns on select mode: checkboxes appear, the whole row ticks its person (a selected row takes the Accent Tint), and Done and Edit step aside. The bar is an Accent Tint strip with 10px corners under the list, padded like the rows and kept in view at the bottom of the window: the count and Select all / Deselect all on the left, delete alone at the far right. ⌘A selects everyone, Escape leaves.

### Status Notes
- **Banner:** Orange Tint with Label text, 12px, 8px corners, for alerts.
- **Update line:** in the menu bar list over its footer, when a new version is ready: Accent Tint
  with Label text, 12px, the large corners, "Version 0.6.0 is ready" and a quiet Install and
  Restart button. Settings › General's Updates group says the same, with Check Now and the daily
  check's switch.
- **Caught up:** a plain group in Label 2, 500, centred, padded 12px.
- **Empty state:** centred Label 2 text with a 15px 600 title in Label. On People and Today it ends with buttons that start adding someone (a primary Add from Contacts…, then outline Add by name and Add from a file…, the header's Add person hidden meanwhile; Add people on iPhone's Today).
- **Adding from a file:** Add person's top row offers Add from Contacts… and Add from a file… side by side (on iPhone, full width under the text). A file's people show in the contact picker's card: "From “friends.csv”" as its heading, how many and what to do in Label 2, a "Names from" pop-up when the file has more than one column of names, Tick all or Untick all at the right over the list, then the same rows (a tick, the disc, the name with "Last in touch Thu, Oct 1" under it in Label 2 when the file gives it, how often), a footer line saying which columns were used, and Cancel and Add. A file that can't be used shows why, centred, with Choose another file….
- **First-run guide:** one page at a time, centred in the window (on iPhone, from the top, with full-width buttons at the bottom as in iOS's setup pages). Two 6px dots on top mark the welcome and Contacts pages, the current one in Label; "You're set", shown only after people were added, has none. The welcome's "how it works" and the Contacts page's promises are rows of a line symbol in a 36px accent-tint rounded square, a 600 line and a Label 2 line under it. The line about the next system question sits just above the buttons, in Label 2.

### iPhone
The same tokens and components, at iOS 26's sizes and shapes (`:root.phone-app` in `src/styles.css`), so it looks like it came with the iPhone:
- **Colours:** iOS's grouped background (`#f2f2f7`, black in dark mode), white groups (`#1c1c1e` dark) with 26px corners and no edge, and buttons as flat grey capsules (`rgb(118 118 128 / 12%)`) instead of raised push buttons. iOS has no user accent, so the accent is the system blue.
- **Fields:** filled grey (Control), 12px corners, no outline; focused, a 1.5px accent edge.
- **Header buttons:** as in iOS, a 44px row above every tab's large title holds the screen's buttons, empty where there are none: People's Select and Add person (a round +; its name stays "Add person"), capsules of glass at the right. Titles line up across tabs and never move or run under the buttons.
- **Edit:** the opened row's top is the row as it was when opened (name and its Missed or Due tag, then the frequency and when line, wrapping, no disc); the form is named "Edit Theo Marsh", then the fields, Delete… (red) alone on its own line, then Cancel and Save changes side by side as in Add person, in the order a screen reader meets them. Opened low in the list, it scrolls up clear of the tab bar.
- **Settings:** Account comes first, as in iOS Settings; on the Mac it closes General. Signed in, Account has two rows: who is signed in with Sign out, then Delete Account… alone in red text. Each asks first in its own row (Cancel first, with focus): Delete Account's question has a 600 title, says the account and the list are deleted everywhere, and ends with a red Delete Account.
- **Type:** 17px body, 15px secondary, 13px section labels, a 34px bold large title per tab, all in rem of iOS's body size (`font: -apple-system-body` on the root in the app), so text follows the user's Dynamic Type size; the tab bar's 10px labels stay fixed, as iOS's do.
- **Rows:** 56px with a 36px disc, inset hairlines that start at the text. People and Blocked rows leave the disc out to give names room; in select mode their hairlines start after the selection circle.
- **Touch:** 44px buttons and fields, 32px pill buttons in rows (their tap area reaches 44px). Nothing typed into is under 16px, or iOS zooms in. Fields show the accent edge when focused, with no Mac glow.
- **iOS controls:** on/off settings are switches (white knob, accent track when on); a pick-one list shows an accent tick on the right of the chosen row; selecting people (after Select) uses round circles that fill with the accent, and the selection bar sits just above the tab bar. People's Select and Add (a round +) are capsules of glass in the row above the large title.
- **People rows:** the name with Done and Edit beside it, and the detail line underneath at full width.
- **Done's question:** an iOS action sheet at the bottom: the question in small grey type on top of one rounded group of answers in accent text, and a separate bold Cancel under it.
- **Day buttons:** 38px circles spread across the row under Custom days' text.
- **Tab bar:** a capsule of glass floating over the page, inset 16px from the sides and 12px (or the home indicator's room) from the bottom, 62px tall. Four tabs (Today, People, Blocked, Settings), 24px line symbols and 10px 500 labels in Label; the selected one in the accent, in a faint grey capsule lens (`--lens`, grey at 7%; white at 9% in dark mode). Today carries an accent badge with the number due. Blocked is a calendar with a "no" badge at its corner, unlike Today's calendar with a tick.
- **Contact picker** (and a file's people): the list scrolls with the page while Cancel (or Skip) and Add stay at the bottom of the screen, over the tab bar.

## Do's and Don'ts

### Do:
- **Do** use the role tokens in `src/styles.css` for every colour, size, radius and gap, so light and dark mode both follow.
- **Do** use the accent token for every primary action and selected state, so the user's Mac accent shows.
- **Do** keep every list row at 48px with a 28px disc, in both Mac windows (56px and 36px on iPhone).
- **Do** show pressed buttons by darkening them: Control Down for grey buttons, brightness 0.86 for accent and red.
- **Do** lift groups with Lift on the Mac, split rows with 0.5px hairlines, and keep glass for what floats.
- **Do** keep the 3px focus ring visible on every control, and keep state changes instant.

### Don't:
- **Don't** add a brand colour or a second action colour beside the accent.
- **Don't** hard-code a blue; use the accent token.
- **Don't** use red for a missed day; missed is orange.
- **Don't** use red for anything but deleting and error messages.
- **Don't** give Done, avatars or the caught-up note a colour of their own.
- **Don't** make buttons sink, move or glow when pressed.
- **Don't** put glass on content (groups, rows, fields), or use it as decoration.
- **Don't** load web fonts; the system face is the only face.
