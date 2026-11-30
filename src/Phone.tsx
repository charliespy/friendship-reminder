/**
 * The iPhone app: the Mac's dropdown and Preferences panes as four tabs, with a tab bar at the bottom.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BlockedPane } from "./BlockedPane";
import { PEOPLE_SYMBOL } from "./components/symbols";
import { UndoProvider } from "./components/UndoBar";
import { formatDay } from "./date";
import { WithGuide } from "./Guide";
import { ReachOut } from "./Dropdown";
import { PeoplePane } from "./PeoplePane";
import { SettingsPane } from "./SettingsPane";
import { NotifyCard } from "./NotifyCard";
import { useNotificationAccess } from "./useNotificationAccess";
import { useShownPerson } from "./useShownPerson";
import { GoneNotice } from "./components/GoneNotice";
import { useView } from "./useView";

type Tab = "today" | "people" | "blocked" | "settings";

/** Tab bar symbols, drawn like SF Symbols: 24 pt, 1.75 pt strokes in the label colour. */
const ICONS: Record<Tab, ReactNode> = {
  today: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <path d="m9 15 2 2 4-4" />
    </>
  ),
  people: PEOPLE_SYMBOL,
  // A calendar with a "no" badge at its corner (the calendar's edge stops short of the badge).
  blocked: (
    <>
      <path d="M12.5 19H6a2.5 2.5 0 0 1-2.5-2.5v-9A2.5 2.5 0 0 1 6 5h9a2.5 2.5 0 0 1 2.5 2.5v5" />
      <path d="M3.5 10h14M7.5 3v4M13.5 3v4" />
      <circle cx="18" cy="18" r="4.25" />
      <path d="m15 21 6-6" />
    </>
  ),
  settings: (
    <>
      {/* A gear: eight teeth (a dashed ring) around a ring, around the hole. */}
      <circle cx="12" cy="12" r="8.6" strokeWidth="2.4" strokeDasharray="2.6 4.15" strokeLinecap="butt" />
      <circle cx="12" cy="12" r="6.6" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
};

const TABS: { id: Tab; title: string }[] = [
  { id: "today", title: "Today" },
  { id: "people", title: "People" },
  { id: "blocked", title: "Blocked" },
  { id: "settings", title: "Settings" },
];

/** What scrolls: the page, or the phone-sized frame in browser dev mode. */
function scroller(): Element | null {
  return document.documentElement.classList.contains("in-browser-phone")
    ? document.getElementById("root")
    : document.scrollingElement;
}

export function Phone() {
  const { view, loadError } = useView();
  const [tab, setTab] = useState<Tab>("today");
  const due = view?.people.filter((p) => p.due).length ?? 0;
  // A link from a contact card: the People tab, at that person.
  const shown = useShownPerson(() => setTab("people"));
  // iOS asks about notifications only when the user turns them on (the guide's last page, Today's
  // card, or Settings).
  const notify = useNotificationAccess();

  // Each tab keeps its own place: the page scrolls as a whole, so leaving a tab saves how far down
  // it was, and coming back puts it there again (the top, the first time).
  const scrolled = useRef<Partial<Record<Tab, number>>>({});
  useLayoutEffect(() => {
    scroller()?.scrollTo?.(0, scrolled.current[tab] ?? 0);
  }, [tab]);
  const open = (next: Tab) => {
    const page = scroller();
    if (next === tab) {
      // Tapping the open tab again goes back to its top, as in iOS apps.
      page?.scrollTo?.({ top: 0, behavior: "smooth" });
      return;
    }
    scrolled.current[tab] = page?.scrollTop ?? 0;
    setTab(next);
  };

  // Today's empty-state button: to People, which takes focus (Today, with the button, is hidden
  // then, and focus would be lost).
  const [focusAdd, setFocusAdd] = useState(0);
  const addPeople = () => {
    open("people");
    setFocusAdd((n) => n + 1);
  };

  const app = (
    <div className="phone">
      <main className="phone-pane">
        {!view ? (
          <p className="empty" role={loadError ? "alert" : undefined}>
            {loadError ?? "Loading…"}
          </p>
        ) : (
          // Every tab stays mounted, so switching keeps a half-filled form and a selection.
          TABS.map((t) => (
            <div key={t.id} id={`pane-${t.id}`} role="tabpanel" aria-labelledby={`tab-${t.id}`} hidden={tab !== t.id}>
              {t.id === "today" ? (
                <section aria-labelledby="today-title">
                  <header className="pane-header">
                    <div>
                      {/* Takes focus when the guide or the card below goes away with the focused button. */}
                      <h2 id="today-title" tabIndex={-1}>
                        Today
                      </h2>
                      <p>{formatDay(view.today, view.today)}</p>
                    </div>
                  </header>
                  {/* Done's Undo shows in a line under the list. */}
                  <UndoProvider>
                    <ReachOut
                      view={view}
                      afterDue={
                        <NotifyCard
                          view={view}
                          notify={notify}
                          afterClose={() => document.getElementById("today-title")}
                        />
                      }
                      addHint={
                        <>
                          Add the people you want to keep up with, and Friendship Reminder will remind you when it's
                          time.
                          <button type="button" className="btn btn-primary empty-action" onClick={addPeople}>
                            Add people
                          </button>
                        </>
                      }
                    />
                  </UndoProvider>
                </section>
              ) : t.id === "people" ? (
                <>
                  <GoneNotice shown={shown} />
                  <PeoplePane view={view} shown={shown} focusAdd={focusAdd} />
                </>
              ) : t.id === "blocked" ? (
                <BlockedPane view={view} />
              ) : (
                <SettingsPane view={view} phone access={notify} />
              )}
            </div>
          ))
        )}
      </main>
      <nav className="tabbar" aria-label="Friendship Reminder">
        <div role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`pane-${t.id}`}
              className="tabbar-item"
              aria-label={t.id === "today" && due > 0 ? `${t.title}, ${due} due` : undefined}
              onClick={() => open(t.id)}
            >
              <span className="tabbar-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">{ICONS[t.id]}</svg>
                {t.id === "today" && due > 0 && <span className="tabbar-badge">{due}</span>}
              </span>
              {t.title}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
  // A new user sees the first-run guide in place of the tabs; then Today's heading (or People's Add
  // person, when a contact card's link opened People meanwhile).
  return view ? (
    <WithGuide view={view} phone notify={notify} landing={tab === "people" ? "add-person" : "today-title"}>
      {app}
    </WithGuide>
  ) : (
    app
  );
}
