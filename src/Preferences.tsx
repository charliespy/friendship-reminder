/** The Settings window (the file keeps its old name): People, Blocked dates and General. */
import { type KeyboardEvent, useEffect, useState } from "react";
import { BlockedPane } from "./BlockedPane";
import { GoneNotice } from "./components/GoneNotice";
import { WithGuide } from "./Guide";
import { PeoplePane } from "./PeoplePane";
import { SettingsPane } from "./SettingsPane";
import { useShownPerson } from "./useShownPerson";
import { useView } from "./useView";

type Tab = "people" | "blocked" | "settings";

const TABS: { id: Tab; title: string }[] = [
  { id: "people", title: "People" },
  { id: "blocked", title: "Blocked dates" },
  { id: "settings", title: "General" },
];

export function Preferences() {
  const { view, loadError } = useView();
  const [tab, setTab] = useState<Tab>("people");
  // A link from a contact card: People, at that person. The dropdown's "Add people…" goes to People
  // with Add person focused.
  const [focusAdd, setFocusAdd] = useState(0);
  const shown = useShownPerson((request) => {
    setTab("people");
    if (request.show === "addPerson") setFocusAdd((n) => n + 1);
  });
  // As in System Settings, the selected row turns grey while the window isn't the one in front.
  const [active, setActive] = useState(() => document.hasFocus());
  useEffect(() => {
    const on = () => setActive(true);
    const off = () => setActive(false);
    window.addEventListener("focus", on);
    window.addEventListener("blur", off);
    return () => {
      window.removeEventListener("focus", on);
      window.removeEventListener("blur", off);
    };
  }, []);
  const due = view?.people.filter((p) => p.due).length ?? 0;

  // A vertical tab list: Up and Down move to the previous and next tab (wrapping round), Home and
  // End to the first and last, and the tab moved to is shown straight away.
  // Counts from the focused tab: a contact card's link can select People while focus is elsewhere.
  const onTabKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
    const at = TABS.findIndex((t) => `tab-${t.id}` === (e.target as HTMLElement).id);
    if (at < 0) return;
    const to =
      e.key === "ArrowDown" ? (at + 1) % TABS.length
      : e.key === "ArrowUp" ? (at - 1 + TABS.length) % TABS.length
      : e.key === "Home" ? 0
      : e.key === "End" ? TABS.length - 1
      : null;
    if (to === null) return;
    e.preventDefault();
    const next = TABS[to]!.id;
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  const prefs = (
    <div className={active ? "prefs" : "prefs is-inactive"}>
      <nav className="sidebar" aria-label="Settings">
        <h1 className="wordmark">Friendship Reminder</h1>
        <div role="tablist" aria-orientation="vertical" onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`pane-${t.id}`}
              // Only the selected tab is a Tab stop, so Tab goes from the tab list into its pane.
              tabIndex={tab === t.id ? 0 : -1}
              aria-label={t.id === "people" && due > 0 ? `${t.title}, ${due} due` : undefined}
              className="tab"
              onClick={(e) => {
                setTab(t.id);
                // WebKit doesn't focus a clicked button; focus it, so the arrow keys work after a click.
                e.currentTarget.focus();
              }}
            >
              {t.title}
              {t.id === "people" && due > 0 && <span className="tag">{due}</span>}
            </button>
          ))}
        </div>
      </nav>
      <main className="pane">
        {view?.unreadableFile && (
          <p className="banner" role="alert">
            Your saved list couldn't be read, so Friendship Reminder started fresh. The old file was kept at{" "}
            <span className="file-path">{view.unreadableFile}</span>.
          </p>
        )}
        {!view ? (
          <p className="empty" role={loadError ? "alert" : undefined}>
            {loadError ?? "Loading…"}
          </p>
        ) : (
          // Every pane stays mounted, so switching tabs keeps a half-filled form and a selection.
          TABS.map((t) => (
            <div
              key={t.id}
              id={`pane-${t.id}`}
              role="tabpanel"
              aria-labelledby={`tab-${t.id}`}
              hidden={tab !== t.id}
            >
              {t.id === "people" ? (
                <>
                  <GoneNotice shown={shown} />
                  <PeoplePane view={view} shown={shown} focusAdd={focusAdd} />
                </>
              ) : t.id === "blocked" ? (
                <BlockedPane view={view} />
              ) : (
                <SettingsPane view={view} />
              )}
            </div>
          ))
        )}
      </main>
    </div>
  );
  // A new user sees the first-run guide in place of the window's panes; then People's Add person.
  return view ? (
    <WithGuide view={view} landing="add-person">
      {prefs}
    </WithGuide>
  ) : (
    prefs
  );
}
