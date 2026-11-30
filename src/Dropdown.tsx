/** The menu bar dropdown: who to reach out to now, who's coming up, and the way to Settings. */
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { api, type Person, type View } from "./api";
import { Avatar } from "./components/Avatar";
import { UndoProvider } from "./components/UndoBar";
import { DoneButton } from "./DoneButton";
import { aimDay, formatDay, parseIso, relativeDay } from "./date";
import { useView } from "./useView";

/** How many upcoming people the dropdown lists. */
const UPCOMING = 5;

/** "Nov 14": the day without its weekday, for narrow screens (with the year when not this year's). */
function shortDay(iso: string, today: string): string {
  const date = parseIso(iso);
  const sameYear = date.getFullYear() === parseIso(today).getFullYear();
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

/**
 * "Aim for Sat, Nov 21", or once a day went by without Done, "Missed Sat, Nov 14 · next Sat, Nov 21":
 * the missed day is the one Done's "On the day suggested" answer names. `short` leaves out the
 * weekdays of a missed row ("Missed Nov 14 · next Nov 21"), to fit beside Done on iPhone.
 */
export function dueLine(p: Person, today: string, short = false): string {
  if (!p.overdue) return `Aim for ${aimDay(p.nextTarget, today)}`;
  const day = (iso: string) => (short ? shortDay(iso, today) : formatDay(iso, today));
  const missed = p.suggestedEarlier ? `Missed ${day(p.suggestedEarlier)}` : "Missed";
  // The next day can be today (missed last weekend, and today is this one's Saturday).
  return `${missed} · ${p.nextTarget <= today ? "aim for today" : `next ${day(p.nextTarget)}`}`;
}

/** "In 4 weeks · Mon, Dec 14": when the reminder comes (the "Coming up" heading says what it is). */
export function upcomingLine(p: Person, today: string): string {
  const when = relativeDay(p.notificationDate, today);
  return `${when.charAt(0).toUpperCase()}${when.slice(1)} · ${formatDay(p.notificationDate, today)}`;
}

function DueRow({
  person,
  today,
  doneRef,
  onDoneStart,
  onDoneFailed,
}: {
  person: Person;
  today: string;
  doneRef: (el: HTMLButtonElement | null) => void;
  onDoneStart: () => void;
  onDoneFailed: () => void;
}) {
  const line = dueLine(person, today);
  const short = dueLine(person, today, true);
  return (
    <li className="person-row" data-testid="due-person" data-overdue={person.overdue}>
      <Avatar name={person.name} />
      <div className="person-text">
        <div className="person-name">{person.name}</div>
        <div className="person-meta" title={line}>
          {/* The iPhone shows the short line (styles.css), the Mac the long one. */}
          <span className={short === line ? undefined : "meta-long"}>{line}</span>
          {short !== line && <span className="meta-short">{short}</span>}
        </div>
      </div>
      <DoneButton
        person={person}
        today={today}
        buttonRef={doneRef}
        onStart={onDoneStart}
        onEnd={(ok) => {
          if (!ok) onDoneFailed();
        }}
      />
    </li>
  );
}

export function UpcomingRow({ person, today }: { person: Person; today: string }) {
  return (
    <li className="person-row" data-testid="upcoming-person">
      <Avatar name={person.name} />
      <div className="person-text">
        <div className="person-name">{person.name}</div>
        <div className="person-meta" title={upcomingLine(person, today)}>
          {upcomingLine(person, today)}
        </div>
      </div>
    </li>
  );
}

/**
 * Who to reach out to now and who's coming up: the dropdown's list, and the iPhone's Today tab.
 * `addHint` says where to add people. `showAll`, when given, is a last line under "Coming up" for when
 * it can't list everyone: it opens the whole list. `afterDue` shows under "Reach out now", over "Coming up"
 * (the iPhone's notifications card).
 */
export function ReachOut({
  view,
  addHint,
  showAll,
  afterDue,
}: {
  view: View;
  addHint: ReactNode;
  showAll?: () => void;
  afterDue?: ReactNode;
}) {
  const due = view.people.filter((p) => p.due);
  const later = view.people.filter((p) => !p.due);
  const upcoming = later.slice(0, UPCOMING);

  // A Done moves its row out of "Reach out now", taking the focused button with it. Focus then goes
  // to the Done button of the row that took its place (or the one before it), or to the
  // caught-up message when nobody is left, so keyboard users don't land back at the top.
  const doneButtons = useRef(new Map<number, HTMLButtonElement>());
  const caughtUp = useRef<HTMLParagraphElement>(null);
  const doneAt = useRef<{ id: number; index: number } | null>(null);
  useEffect(() => {
    const pending = doneAt.current;
    if (!pending || due.some((p) => p.id === pending.id)) return;
    doneAt.current = null;
    // Only if focus was lost with the row; never take it from somewhere the user moved it.
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = due[Math.min(pending.index, due.length - 1)];
    (next ? doneButtons.current.get(next.id) : caughtUp.current)?.focus();
  });

  return (
    <div className="dropdown-body">
      {view.unreadableFile && (
        <p className="banner" role="alert">
          Your saved list couldn't be read, so Friendship Reminder started fresh. The old file was kept at{" "}
          <span className="file-path">{view.unreadableFile}</span>.
        </p>
      )}
      {view.people.length === 0 ? (
        <div className="empty">
          <strong>Nobody here yet</strong>
          {addHint}
        </div>
      ) : (
        <>
          <section className="dropdown-section" aria-labelledby="due-label">
            <h2 className="section-label" id="due-label">
              Reach out now
            </h2>
            {due.length === 0 ? (
              <p className="caught-up" ref={caughtUp} tabIndex={-1}>
                You're all caught up.
              </p>
            ) : (
              <ul className="list due-list">
                {due.map((p, index) => (
                  <DueRow
                    key={p.id}
                    person={p}
                    today={view.today}
                    doneRef={(el) => {
                      if (el) doneButtons.current.set(p.id, el);
                      else doneButtons.current.delete(p.id);
                    }}
                    onDoneStart={() => (doneAt.current = { id: p.id, index })}
                    onDoneFailed={() => {
                      if (doneAt.current?.id === p.id) doneAt.current = null;
                    }}
                  />
                ))}
              </ul>
            )}
          </section>
          {afterDue}
          {upcoming.length > 0 && (
            <section className="dropdown-section" aria-labelledby="upcoming-label">
              <h2 className="section-label" id="upcoming-label">
                Coming up
              </h2>
              <ul className="list">
                {upcoming.map((p) => (
                  <UpcomingRow key={p.id} person={p} today={view.today} />
                ))}
              </ul>
              {showAll && later.length > upcoming.length && (
                <button type="button" className="btn btn-quiet btn-sm show-all" onClick={showAll}>
                  All {view.people.length} people…
                </button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

export function DropdownContent({ view }: { view: View }) {
  return (
    <>
      {/* Done's Undo shows in a line under the list. */}
      <UndoProvider>
        <ReachOut
          view={view}
          addHint={
            <>
              Add the people you want to keep up with, and Friendship Reminder will remind you when it's time.
              <button
                type="button"
                className="btn btn-outline empty-action"
                onClick={() => api.openPreferences("addPerson")}
              >
                Add people…
              </button>
            </>
          }
          showAll={() => api.openPreferences("people")}
        />
      </UndoProvider>
      <footer className="dropdown-footer">
        <button className="btn btn-quiet btn-sm" onClick={() => api.openPreferences()}>
          Settings…
        </button>
        <button className="btn btn-quiet btn-sm" onClick={() => api.quit()}>
          Quit Friendship Reminder
        </button>
      </footer>
    </>
  );
}

/** The dropdown's window height, in points: it fits the list, between these (tauri.conf.json has the most). */
const MIN_HEIGHT = 220;
const MAX_HEIGHT = 520;

/**
 * The controls the arrow keys move between: the Done buttons, the list's own buttons and the footer's,
 * in order. With "Keyboard navigation" off in macOS (the default), Tab in WebKit skips buttons, so
 * these keys are how the keyboard reaches them.
 */
function stops(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("button:not(:disabled)")].filter((b) => !b.closest("dialog"));
}

/**
 * Keys for the dropdown, as in a Mac menu: Up and Down move between its buttons, Home and End to the
 * first and last (Return or Space presses the focused one), Command-comma opens Settings, Command-Q
 * quits, and Escape hides it.
 */
function onDropdownKey(e: KeyboardEvent, root: HTMLElement | null) {
  // Escape in Done's question closes just the question (it stops the key there).
  if (e.key === "Escape") {
    api.hideDropdown();
    return;
  }
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.shiftKey) return;
  if (e.metaKey) {
    if (e.key === ",") {
      e.preventDefault();
      api.openPreferences();
    } else if (e.key === "q" || e.key === "Q") {
      e.preventDefault();
      api.quit();
    }
    return;
  }
  if (!root || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  // Done's question (a dialog) and any field keep their own keys.
  const from = e.target instanceof HTMLElement ? e.target : null;
  if (from?.closest("dialog, input, textarea, select")) return;
  const all = stops(root);
  if (all.length === 0) return;
  e.preventDefault();
  const at = from ? all.indexOf(from) : -1;
  const to =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? all.length - 1
        : at < 0
          ? e.key === "ArrowDown"
            ? 0
            : all.length - 1
          : e.key === "ArrowDown"
            ? Math.min(at + 1, all.length - 1)
            : Math.max(at - 1, 0);
  all[to]!.focus();
  all[to]!.scrollIntoView?.({ block: "nearest" });
}

/**
 * Fits the window to the list (up to MAX_HEIGHT, past which the list scrolls), so a short list
 * isn't a tall empty window. In the browser, the frame that stands in for the window follows.
 */
function useFitHeight(main: RefObject<HTMLElement | null>) {
  const last = useRef(0);
  useLayoutEffect(() => {
    const root = main.current;
    if (!root) return;
    const fit = () => {
      const parts = [...root.children] as HTMLElement[];
      // The list's own height: its box stretches no further than its content, up to the window's.
      const height = parts.reduce(
        (sum, el) => sum + (el.classList.contains("dropdown-body") ? el.scrollHeight : el.offsetHeight),
        0,
      );
      const want = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height)));
      if (want === last.current) return;
      last.current = want;
      if (document.documentElement.classList.contains("in-browser")) {
        document.documentElement.style.setProperty("--dropdown-height", `${want}px`);
      } else {
        api.fitDropdown(want).catch(() => {});
      }
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(fit);
    for (const el of root.querySelectorAll(
      ".dropdown-header, .dropdown-body > *, .dropdown-section > *, .dropdown-footer",
    )) {
      watch.observe(el);
    }
    return () => watch.disconnect();
  });
}

export function Dropdown() {
  const { view, loadError } = useView();
  const main = useRef<HTMLElement>(null);
  useFitHeight(main);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onDropdownKey(e, main.current);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className="dropdown" ref={main}>
      <header className="dropdown-header">
        <h1 className="wordmark">Friendship Reminder</h1>
        {view && <span className="muted">{formatDay(view.today, view.today)}</span>}
      </header>
      {view ? (
        <DropdownContent view={view} />
      ) : (
        <p className="empty" role={loadError ? "alert" : undefined}>
          {loadError ?? "Loading…"}
        </p>
      )}
    </main>
  );
}
