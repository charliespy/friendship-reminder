---
target: every page, workflow and feature (Mac and iPhone)
total_score: 25
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 5
target_identity: "file:/Users/charliesun/Code/friendship-reminder/.claude/worktrees/critique-fixes/src/Dropdown.tsx"
target_fingerprint: "sha256:0bd66fc731a0361420ca3fe94d5904f7fa6753bf4e313e11f98536d9521a1c7e"
target_path: /Users/charliesun/Code/friendship-reminder/.claude/worktrees/critique-fixes/src/Dropdown.tsx
timestamp: 2026-11-30T17-25-45Z
slug: src-dropdown-tsx
---
Method: multi-agent (A: Mac, iPhone and workflow design reviews · B: detector + WebKit evidence)

## Design Health Score (whole app, averaged across the three A reviews: Mac 28, iPhone 27, workflows 25)
| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of system status | 3 | Done gives no confirmation; Mac never says when macOS notifications are off |
| 2 | Match system / real world | 2 | Row "aim for Nov 21" vs dialog "day suggested Nov 14"; "one round"; "web addresses on a card" |
| 3 | User control and freedom | 2 | No undo for Done or removing blocked dates; Skip drops ticked people |
| 4 | Consistency and standards | 2 | Three names for one permission; Preferences vs Settings (macOS 13+); checkboxes always on |
| 5 | Error prevention | 3 | Good date limits, Save/Discard draft; Sign out unconfirmed |
| 6 | Recognition rather than recall | 3 | Edit form untitled, away from the row |
| 7 | Flexibility and efficiency | 2 | No arrow keys / ⌘, / ⌘Q in the dropdown; no search or select all |
| 8 | Aesthetic and minimalist design | 3 | "Missed" said three times per row; meta lines wrap on iPhone |
| 9 | Error recovery | 2 | Contacts denied: no Open Settings; wrong iOS Settings path; raw OS errors |
| 10 | Help and documentation | 3 | Good inline help, wordy in Settings |
| **Total** | | **25/40** | Acceptable |

## Design Specificity Verdict
Palette and type say Apple; layouts in People, Settings and iPhone forms still read as a web app in a native window. Detector: 0 anti-patterns in markup; 6 design-system advisories (deliberate native values); accent #007aff contrast 3.6-4.0:1 (system colour, user-set); nested-cards and flat-hierarchy on the dropdown are false positives.

## Priority Issues
1. [P1] Two "suggested" days: row shows the next aim day, Done dialog offers the missed day. Fix: row names the missed day. (/impeccable clarify)
2. [P1] No undo or confirmation after Done; blocked-date remove instant. Fix: undo bar, core undo command. (/impeccable harden)
3. [P1] Mac asks for notifications at launch, unexplained; Contacts-denied dead end; wrong iOS Settings path. (/impeccable onboard)
4. [P1] iPhone: no Dynamic Type, 22-32pt targets, meta lines wrap, picker actions at the end of the list. (/impeccable adapt)
5. [P1] Dropdown not keyboard usable with macOS keyboard navigation off; no ⌘, / ⌘Q. (/impeccable audit)

## Persona Red Flags
Alex: no arrows/shortcuts, no search/select all, edit form jumps to top. Sam: clipped Done focus ring, errors not tied to fields, no Dynamic Type. Jordan: empty dropdown dead end, "Custom day" with all days, three add buttons. Casey: selection bar off-screen, picker Add at the list end.

## Minor Observations
Separator ", " vs " · "; disabled Save loud in dark mode; "What" label in Blocked; unlabelled blocks titled "Blocked"; Today/Blocked tab icons alike; select looks like text; sidebar always accent-filled.

## Questions to Consider
Should the dropdown fit its content? Does Done need a dialog every time?
